"""仅在明确指定的场景中注入 staging 网络故障。"""

import asyncio
import json
import os
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

from mitmproxy import http
from response_overrides import is_staging as is_staging_api

CONTROL_HOST = "test-mitmproxy.invalid"
FAULT_PATHS = {
    "hall-timeout": "/public/v1/hall_matching/available.json",
    "login-failure": "/public/v10/user/login/username/password",
    "club-failure": "/v10/club",
}
RECONNECT_ROOM_ID = "reconnect-local-fixture-7452"
RECONNECT_PATH = f"/v1/room/{RECONNECT_ROOM_ID}"
RECONNECT_SCENARIOS = {"room-reconnect-failure", "room-reconnect-opening", "room-reconnect-closed"}
BUY_IN_FAILURE = "buy-in-pending-failure"
SCENARIOS = (None, *FAULT_PATHS, "visual-stable", "club-search-result", "email-query-pending",
             BUY_IN_FAILURE, *RECONNECT_SCENARIOS)
CLUB_SEARCH_KEYWORD = "VisualClubSearch"
CLUB_SEARCH_ID = "12f2cb6e-9045-4910-b58a-7d3903f56a39"
CLUB_SEARCH_RESULT = {
    "id": CLUB_SEARCH_ID,
    "club_no": "12345678",
    "name": "搜索测试俱乐部",
    "area": "测试地区",
    "member_count": 7,
    "description": "用于验证搜索结果的固定俱乐部",
    "owner_id": "visual-club-owner",
    "admin_ids": [],
}


def json_response(flow, payload, status=200):
    """构造带 JSON 类型及跨域响应头的故障场景响应。"""
    return http.Response.make(
        status,
        json.dumps(payload).encode(),
        {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": flow.request.headers.get("Origin", "*"),
            "Access-Control-Allow-Credentials": "true",
            "Vary": "Origin",
        },
    )


def reconnect_room_response(scenario):
    """生成固定假房间的开放或关闭查询响应，绝不访问上游房间。"""
    return {"ok": True, "result": {
        "room_id": RECONNECT_ROOM_ID,
        "room_status": "closed" if scenario == "room-reconnect-closed" else "opening",
        "room_name": "恢复测试房间", "is_official": False,
        "created_at": "2026-01-01T00:00:00Z", "timing_at": "2026-01-01T00:00:00Z",
        "remaining_seconds": 120, "booking_seconds": 120,
        "options": {"game_type": "texas_holdem", "game_version": {
            "type": "texas_holdem", "engineType": "react_native", "buildNumber": 1,
        }},
    }}


class NetworkFaults:
    """在限定接口上注入延迟、登录或俱乐部故障，并提供认证控制入口。"""
    def __init__(self):
        """初始化token、scenario、intercepted_requests、proxied_requests、stabilized_requests等状态。"""
        self.token = os.environ["MITMPROXY_CONTROL_TOKEN"]
        self.scenario = None
        self.buy_in_user_id = None
        self.intercepted_requests = 0
        self.proxied_requests = 0
        self.stabilized_requests = 0
        self.club_search_requests = 0
        self.club_details_requests = 0

    def control(self, flow):
        """验证控制令牌并切换已登记的网络故障场景。"""
        if flow.request.headers.get("X-E2E-Control-Token") != self.token:
            flow.response = http.Response.make(403, b"Forbidden")
            return
        path = urlsplit(flow.request.path).path
        if flow.request.method == "POST" and path == "/scenario":
            try:
                payload = json.loads(flow.request.content)
                scenario = payload["scenario"]
                if scenario not in SCENARIOS:
                    raise ValueError("Unknown scenario")
                buy_in_user_id = self.read_buy_in_user_id(scenario, payload)
            except (ValueError, KeyError, TypeError):
                flow.response = http.Response.make(400, b"Invalid scenario")
                return
            self.scenario = scenario
            self.buy_in_user_id = buy_in_user_id
            if scenario is not None:
                self.intercepted_requests = 0
                self.club_search_requests = 0
                self.club_details_requests = 0
        elif flow.request.method != "GET" or path != "/status":
            flow.response = http.Response.make(404, b"Not found")
            return
        flow.response = json_response(flow, {
            "scenario": self.scenario,
            "interceptedRequests": self.intercepted_requests,
            "proxiedRequests": self.proxied_requests,
            "stabilizedRequests": self.stabilized_requests,
            "clubSearchRequests": self.club_search_requests,
            "clubDetailsRequests": self.club_details_requests,
        })

    def mock_existing_username(self, flow, path):
        """登录故障场景中保留用户名已存在分支，避免触发自动注册。"""
        if self.scenario != "login-failure" or path != "/public/v10/user/username/is_existed":
            return False
        # 保留用户名已存在的分支，避免测试账号缺失时自动注册。
        flow.response = json_response(flow, {"ok": True, "result": {"is_existed": True}})
        return True

    @staticmethod
    def read_buy_in_user_id(scenario, payload):
        """失败场景须绑定实际已登录账号，拒绝无效账号。"""
        if scenario == BUY_IN_FAILURE:
            user_id = payload["userId"]
            if not isinstance(user_id, str):
                raise TypeError("Invalid user id")
            return str(UUID(user_id))
        return None

    def matches_fault(self, url, method):
        """按场景路径与必要查询参数判断请求是否应注入故障。"""
        if self.scenario == BUY_IN_FAILURE:
            return method == "GET" and url.path == f"/v10/buy_in/auditor/{self.buy_in_user_id}/applications/pending"
        if url.path != FAULT_PATHS.get(self.scenario):
            return False
        if self.scenario == "club-failure":
            return "user_id" in parse_qs(url.query, keep_blank_values=True)
        return True

    def mock_club_search_result(self, flow, url):
        """只替换本例只读搜索和指定俱乐部资料，其他业务流量继续透传。"""
        if self.scenario != "club-search-result":
            return False
        search_path = url.path == "/v10/club/search"
        details_path = url.path == "/v10/clubs"
        if not search_path and not details_path:
            return False
        if flow.request.method == "OPTIONS":
            return False
        if search_path:
            keyword = parse_qs(url.query, keep_blank_values=True).get("keyword")
            if flow.request.method != "GET" or keyword != [CLUB_SEARCH_KEYWORD]:
                return False
            self.club_search_requests += 1
            flow.response = json_response(flow, {"ok": True, "result": [CLUB_SEARCH_ID]})
            return True
        try:
            body = json.loads(flow.request.content)
        except (ValueError, TypeError):
            body = None
        if flow.request.method != "PUT" or body != {"club_ids": [CLUB_SEARCH_ID]}:
            return False
        self.club_details_requests += 1
        flow.response = json_response(flow, {"ok": True, "result": [CLUB_SEARCH_RESULT]})
        return True

    def mock_reconnect_room(self, flow, url):
        """只处理已明确选择的假房间场景，隔离该房间的所有实际请求。"""
        if self.scenario not in RECONNECT_SCENARIOS or url.path != RECONNECT_PATH:
            return False
        if flow.request.method == "OPTIONS":
            flow.response = http.Response.make(204, b"", {
                "Access-Control-Allow-Origin": flow.request.headers.get("Origin", "*"),
                "Access-Control-Allow-Methods": "GET, OPTIONS",
                "Access-Control-Allow-Headers": flow.request.headers.get("Access-Control-Request-Headers", "*"),
                "Access-Control-Allow-Credentials": "true",
            })
            return True
        if flow.request.method != "GET":
            flow.response = http.Response.make(405, b"Read-only fixture")
            return True
        self.intercepted_requests += 1
        if self.scenario == "room-reconnect-failure":
            if flow.killable:
                flow.kill()
        else:
            flow.response = json_response(flow, reconnect_room_response(self.scenario))
        return True

    async def isolate_email_authentication(self, flow, url):
        """挂起邮箱存在检查并隔离本例所有认证请求，避免发送真实注册或登录。"""
        if self.scenario != "email-query-pending" or not url.path.startswith("/public/v10/user/"):
            return False
        self.intercepted_requests += 1
        if url.path == "/public/v10/user/email/is_existed":
            await asyncio.sleep(12)
        if flow.killable:
            flow.kill()
        return True

    async def request(self, flow: http.HTTPFlow):
        """路由代理控制与业务请求，仅对当前匹配场景执行故障注入。"""
        if flow.response:
            return
        if flow.request.host == CONTROL_HOST:
            self.control(flow)
            return
        self.proxied_requests += 1
        url = urlsplit(flow.request.path)
        # 故障注入放行 CORS 预检和非 staging 流量。
        if not is_staging_api(flow.request.host):
            return
        if self.mock_reconnect_room(flow, url) or self.mock_club_search_result(flow, url):
            return
        if flow.request.method == "OPTIONS":
            return
        if (await self.isolate_email_authentication(flow, url) or
                self.mock_existing_username(flow, url.path) or not self.matches_fault(url, flow.request.method)):
            return
        self.intercepted_requests += 1
        if self.scenario == "hall-timeout" and self.intercepted_requests == 1:
            # 异步延迟保证其他请求和控制接口仍可响应。
            await asyncio.sleep(12)
        if flow.killable:
            flow.kill()


addons = [NetworkFaults()]
