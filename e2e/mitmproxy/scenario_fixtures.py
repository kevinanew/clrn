"""应用、交互和动画共用的具名网络场景；未选择时完整透传。"""

import asyncio
import copy
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from mitmproxy import ctx, http
from response_overrides import is_staging, patch_result
from tls_handshake_recovery import TlsHandshakeRecovery

CONTROL_HOST = 'fixtures-mitmproxy.invalid'
DATA = Path(__file__).with_name('data')
BUY_IN_NEXT_PAGE = 'interaction-page-2'
MATCHING_PATHS = {f'/v1/hall_matching/{action}' for action in ('join', 'quit', 'keep_waiting')}
PAYMENT_ORDER = re.compile(r'/v\d+/(?:alipay_order/order|virtual_payment/order|telegram_payment/user/[^/]+/order)')
SCENES = {'none', 'daily-bonus', 'club-empty', 'wallet-empty', 'wallet-populated', 'mall',
          'invitation', 'matching', 'slot', 'club-skeleton', 'launch', 'pagination',
          'club-error', 'hall-error', 'auto-rebuy', 'public-api-standby'}
PHASES = {name: {'ready'} for name in SCENES}
for name in ('launch', 'club-skeleton', 'auto-rebuy'):
    PHASES[name] |= {'hold', 'release'}
for name in ('club-error', 'hall-error'):
    PHASES[name].add('release')
PHASES['public-api-standby'] = {'hold', 'first', 'release'}
PHASES['slot'] |= {'coin', 'currency_diamond', 'energy', 'exhausted'}
PHASES['pagination'] |= {'initial-failure', 'hold', 'next-page-failure'}


def data(name):
    """读取指定名称的共用场景 JSON 数据。"""
    return json.loads((DATA / f'{name}.json').read_text())


def respond(flow, body, status=200):
    """向代理流写入 JSON 响应及必要跨域头。"""
    flow.response = http.Response.make(status, json.dumps(body).encode(), {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': flow.request.headers.get('Origin', '*'),
        'Access-Control-Allow-Credentials': 'true', 'Vary': 'Origin',
    })


def result(flow, body):
    """将夹具内容包装成成功业务结果并发送。"""
    respond(flow, {'ok': True, 'result': body})


def clubs():
    """构造用于列表交互验证的固定俱乐部资料。"""
    return [{'id': f'00000000-0000-4000-8000-00000000010{i}', 'club_no': 100 + i,
             'name': f'TestClub{i}', 'owner_id': 'visual-owner', 'member_count': 5,
             'created_at': '2026-01-01T00:00:00Z', 'admin_ids': [], 'game_type': 'texas_holdem'}
            for i in (1, 2)]


def applications(start, count):
    """从指定偏移生成固定数量的带入申请记录。"""
    return [{'application_id': f'interaction-{i}', 'status': 'approve', 'amount': 100,
             'user_id': 'interaction-player', 'created_at': '2026-09-01T00:00:00Z',
             'auditor_id': 'interaction-auditor', 'nickname': f'滚动玩家{i}',
             'building_name': '交互测试', 'room_name': '分页牌局'} for i in range(start, start + count)]


def parse_websocket_command(line):
    """解析命令及其路由；无效帧交由调用者原样透传。"""
    frame = json.loads(line)
    if not isinstance(frame, dict):
        raise ValueError('Not a command')
    params = frame.get('params') or {}
    payload = params.get('data') or {}
    path = payload.get('path', '')
    if not isinstance(path, str):
        raise ValueError('Not a path')
    return frame, payload, path


class StartupProbeGate:
    """放行首个受控健康响应，其余响应须等到测试明确释放。"""
    def __init__(self):
        """每轮选线创建相互独立的首台及备用闸门。"""
        self.first = asyncio.Event()
        self.remaining = asyncio.Event()
        self.first_sent = False

    def advance(self, phase):
        """只打开当前阶段允许发送的响应。"""
        if phase != 'hold':
            self.first.set()
        if phase == 'release':
            self.remaining.set()

    async def wait(self):
        """并发探测只放行第一条，其余在备用阶段保持挂起。"""
        await self.first.wait()
        if not self.first_sent:
            self.first_sent = True
            return
        await self.remaining.wait()


class ScenarioFixtures:
    """管理分页、商城、钱包与动画场景的可控 HTTP 和 WebSocket 夹具。"""
    def __init__(self):
        """初始化token、name、phase、visual、user_id等状态。"""
        self.token = os.environ['MITMPROXY_CONTROL_TOKEN']
        self.name = 'none'
        self.phase = 'ready'
        self.visual = False
        self.user_id = ''
        self.room_id = ''
        self.house_id = ''
        self.requests = self.held = self.spins = 0
        self.energy_reads = 0
        self.observed = []
        self.cursors = []
        self.gate = asyncio.Event()
        self.gate.set()
        self.startup_probes = StartupProbeGate()

    def status(self):
        """返回场景请求、挂起、旋转与分页游标等观测状态。"""
        return {'requests': self.requests, 'held': self.held, 'spins': self.spins,
                'energyReads': self.energy_reads, 'observed': self.observed, 'cursors': self.cursors}

    def control(self, flow):
        """校验令牌并执行夹具选择、释放与状态控制命令。"""
        if flow.request.headers.get('X-E2E-Control-Token') != self.token:
            respond(flow, {'error': 'Forbidden'}, 403)
            return
        path = urlsplit(flow.request.path).path
        try:
            if path == '/fixtures/select' and flow.request.method == 'POST':
                body = flow.request.json()
                if not isinstance(body, dict):
                    raise ValueError('Expected command object')
                name, phase = body['name'], body.get('phase', 'ready')
                if not isinstance(name, str) or not isinstance(phase, str) or name not in SCENES or phase not in PHASES[name]:
                    raise ValueError('Unknown scenario or phase')
                if not set(body) <= {'name', 'phase', 'userId', 'roomId'}:
                    raise ValueError('Response payloads are not accepted')
                if any(not isinstance(body[key], str) or not body[key] for key in ('userId', 'roomId') if key in body):
                    raise ValueError('Invalid owner')
                if name == 'auto-rebuy' and (not body.get('roomId') or body['roomId'] != self.room_id):
                    raise ValueError('Room must be observed in a real creation response')
                if 'roomId' in body and name != 'auto-rebuy':
                    raise ValueError('This scene has no room parameter')
                if 'userId' in body and self.user_id and self.user_id != body['userId']:
                    raise ValueError('Another user owns this proxy')
                self.gate.set()
                if self.name != name:
                    self.requests = self.held = self.spins = 0
                    self.energy_reads = 0
                    self.observed, self.cursors = [], []
                self.set_startup_phase(name, phase)
                self.name, self.phase = name, phase
                if 'userId' in body:
                    self.user_id = body['userId']
                self.gate = asyncio.Event()
                if phase != 'hold':
                    self.gate.set()
            elif path == '/fixtures/environment' and flow.request.method == 'POST':
                body = flow.request.json()
                if body != {'visual': True}:
                    raise ValueError('Unknown environment')
                self.visual = True
            elif path != '/fixtures/status' or flow.request.method != 'GET':
                raise ValueError('Unknown command')
        except (ValueError, TypeError, KeyError, AttributeError):
            respond(flow, {'error': 'Invalid scenario command'}, 400)
            return
        respond(flow, self.status())

    def set_startup_phase(self, name, phase):
        """仅切换本用例的探测闸门，退出场景时让剩余响应继续。"""
        if name != 'public-api-standby':
            self.startup_probes.advance('release')
            return
        if self.name != name:
            self.startup_probes = StartupProbeGate()
        self.startup_probes.advance(phase)

    async def wait(self):
        """累计挂起请求数并等待当前场景闸门放行。"""
        self.held += 1
        gate = self.gate
        await gate.wait()

    def blocks_payment(self, path, method):
        """固定商品仅用于展示；视觉环境和商城场景不得发出真实订单写入。"""
        return ((self.visual or self.name == 'mall') and isinstance(path, str)
                and method in ('POST', 'PUT', 'PATCH', 'DELETE') and PAYMENT_ORDER.fullmatch(path))

    def blocked_write_error(self, path, method):
        """统一返回 HTTP 夹具禁止真实写入时的错误码。"""
        if self.blocks_payment(path, method):
            return 'fixture_payment_forbidden'
        if self.visual and re.fullmatch(r'/public/v\d+/user/register/.*', path):
            return 'fixture_registration_forbidden'
        return None

    async def request(self, flow):
        """按当前夹具场景、来源及请求方法路由或挂起业务读取。"""
        if flow.request.host == CONTROL_HOST:
            self.control(flow)
            return
        if flow.response:
            return
        path = urlsplit(flow.request.path).path
        method = flow.request.method
        if not self.accept_request(flow, path, method):
            return
        handlers = {
            'launch': self.handle_basic_request, 'slot': self.handle_basic_request,
            'matching': self.handle_basic_request, 'club-empty': self.handle_basic_request,
            'mall': self.handle_basic_request,
            'public-api-standby': self.handle_startup_probe,
            'wallet-empty': self.handle_wallet_bonus_request, 'wallet-populated': self.handle_wallet_bonus_request,
            'daily-bonus': self.handle_wallet_bonus_request, 'invitation': self.handle_invitation_request,
            'club-skeleton': self.handle_club_skeleton_request, 'pagination': self.handle_pagination_request,
            'club-error': self.handle_error_rebuy_request, 'hall-error': self.handle_error_rebuy_request,
            'auto-rebuy': self.handle_error_rebuy_request,
        }
        if handler := handlers.get(self.name):
            await handler(flow, path, method)

    async def handle_startup_probe(self, flow, path, method):
        """只替换选定弱网用例的健康 GET，候选清单和实际业务读取继续透传。"""
        if method == 'GET' and path == '/node/v1/status':
            await self.startup_probes.wait()
            respond(flow, {'server_load': 'normal'})

    def accept_request(self, flow, path, method):
        """过滤来源并处理视觉环境的共用保护和固定响应。"""
        if self.visual and (flow.request.host == 'freshchat.com' or flow.request.host.endswith('.freshchat.com')):
            if flow.killable:
                flow.kill()
            return False
        if not is_staging(flow.request.host) or method == 'OPTIONS':
            return False
        if error := self.blocked_write_error(path, method):
            respond(flow, {'ok': False, 'error': error}, 403)
            return False
        if self.visual and method == 'GET' and path == '/public/v10/profile/country':
            respond(flow, data('country'))
            return False
        return True

    def own_club_list(self, flow, path, method):
        """判断是否查询当前测试账号的俱乐部列表。"""
        return (self.user_id and method == 'GET' and path == '/v10/club'
                         and parse_qs(urlsplit(flow.request.path).query, keep_blank_values=True)
                         .get('user_id') == [self.user_id])

    async def handle_basic_request(self, flow, path, method):
        """处理启动、商城、匹配及空俱乐部场景。"""
        if self.name == 'launch' and path == '/node/v1/status' and method == 'GET':
            await self.wait()
            return
        if self.name == 'slot' and re.fullmatch(r'/v2/slot_machine/user/[^/]+/(energy|spin)', path):
            respond(flow, self.slot_reply(path))
            return
        if self.name == 'matching' and path in MATCHING_PATHS and method == 'POST':
            self.requests += 1
            result(flow, {})
        elif self.name == 'club-empty' and self.own_club_list(flow, path, method):
            result(flow, {'clubs': []})
        elif self.name == 'mall' and method == 'GET' and re.fullmatch(r'/v\d+/alipay_order/goods', path):
            respond(flow, data('goods'))

    async def handle_wallet_bonus_request(self, flow, path, method):
        """处理钱包和每日签到场景。"""
        if self.name in ('wallet-empty', 'wallet-populated') and self.user_id and method == 'GET' and re.fullmatch(rf'/v11/wallet/{re.escape(self.user_id)}/currency/(coin|diamond)/statement', path):
            currency = path.split('/')[-2]
            statements = data('wallet-statements')[currency] if self.name == 'wallet-populated' else []
            self.observed.append(f'wallet:{currency}')
            result(flow, {'currency_name': currency, 'statements': statements})
        elif self.name == 'daily-bonus' and method == 'GET' and path == '/v2/check_in/seven_day/rule':
            respond(flow, data('check-in-rule'))
        elif self.name == 'daily-bonus' and method == 'GET' and path == '/v2/check_in/seven_day/current':
            result(flow, [{'check_in_at': datetime.now(timezone.utc).isoformat()}])

    async def handle_invitation_request(self, flow, path, method):
        """处理邀请场景。"""
        if self.name == 'invitation' and method == 'PUT' and path == '/v2/building/rooms' and self.house_id:
            try:
                requested = flow.request.json()
            except ValueError:
                return
            if isinstance(requested, dict) and requested.get('building_ids') == [self.house_id]:
                rooms = data('invitation')
                rooms['result'][0].update(building_id=self.house_id, creator_id=self.user_id)
                respond(flow, rooms)

    async def handle_club_skeleton_request(self, flow, path, method):
        """处理俱乐部骨架场景和等待放行。"""
        if self.name == 'club-skeleton':
            if self.own_club_list(flow, path, method):
                result(flow, {'clubs': [{'id': club['id']} for club in clubs()]})
            elif method == 'PUT' and path == '/v10/clubs':
                try:
                    requested = flow.request.json()
                except ValueError:
                    return
                if requested == {'club_ids': [club['id'] for club in clubs()]}:
                    self.requests += 1
                    await self.wait()
                    result(flow, clubs())

    async def handle_pagination_request(self, flow, path, method):
        """仅为测试账号的只读带入申请提供可控响应。"""
        if not self.user_id or method != 'GET' or not re.fullmatch(
                rf'/v10/buy_in/auditor/{re.escape(self.user_id)}/applications/(pending|processed)', path):
            return
        cursor = parse_qs(urlsplit(flow.request.path).query).get('next_page', [None])[0]
        tab = path.rsplit('/', 1)[-1]
        if tab == 'processed' and cursor in (None, BUY_IN_NEXT_PAGE):
            self.cursors.append(cursor)
        if await self.fail_buy_in_request(flow, cursor):
            return
        if tab == 'pending':
            result(flow, {'applications': [], 'next_page': None})
        elif cursor not in (None, BUY_IN_NEXT_PAGE):
            respond(flow, {'error': 'Unknown cursor'}, 400)
        else:
            result(flow, {'applications': applications(13, 3) if cursor else applications(1, 12),
                          'next_page': None if cursor else BUY_IN_NEXT_PAGE})

    async def fail_buy_in_request(self, flow, cursor):
        """在初次失败、挂起重试或下一页失败三种阶段故障注入。"""
        phase = self.phase
        if phase == 'hold':
            await self.wait()
        if phase in ('initial-failure', 'hold') or (phase == 'next-page-failure' and cursor == BUY_IN_NEXT_PAGE):
            # 用 429 隔离按钮重试，避免 5xx 触发公共 API 自动切线。
            respond(flow, {'ok': False, 'error': 'fixture_buy_in_unavailable'}, 429)
            return True
        return False

    async def handle_error_rebuy_request(self, flow, path, method):
        """处理错误注入及自动补码场景。"""
        if self.name in ('club-error', 'hall-error') and method == 'GET':
            target = (path == '/v10/club' and 'user_id' in parse_qs(urlsplit(flow.request.path).query)
                      if self.name == 'club-error' else path == '/public/v1/hall_matching/available.json')
            if target:
                self.requests += 1
                if self.phase != 'release' and flow.killable:
                    flow.kill()
        elif self.name == 'auto-rebuy' and method == 'PUT' and path in (
                f'/v10/texas_holdem/room/{self.room_id}/user_settings/enable_auto_rebuy',
                f'/v10/texas_holdem/room/{self.room_id}/user_settings/disable_auto_rebuy'):
            self.requests += 1
            await self.wait()
            result(flow, {'auto_rebuy': path.endswith('/enable_auto_rebuy')})

    def response(self, flow):
        """在限定真实响应中稳定展示字段，保留未命中的业务数据。"""
        if not is_staging(flow.request.host) or not flow.response or flow.response.status_code != 200:
            return
        path = urlsplit(flow.request.path).path
        try:
            body = flow.response.json()
            if body.get('ok') is not True:
                return
            value = body.get('result')
            if flow.request.method in ('GET', 'PUT') and re.fullmatch(r'/v10/house/user/[^/]+', path) and isinstance(value, dict):
                owner = path.rsplit('/', 1)[-1]
                if not self.user_id or self.user_id == owner:
                    self.user_id = owner
                    self.house_id = value.get('house_id', '')
            if flow.request.method == 'POST' and path == '/v3/pay_action/do' and isinstance(value, dict) and not self.room_id:
                request = flow.request.json()
                action, config = request.get('action_url'), request.get('action_json')
                if (isinstance(action, dict) and isinstance(config, dict)
                        and action.get('method') == 'POST'
                        and action.get('path') in ('/v2/building/$building_id$/room', '/v2/building/<building_id>/room')
                        and config.get('game_type') in ('texas_holdem', 'texas_react_native')
                        and request.get('user_id') == self.user_id
                        and isinstance(value.get('room_id'), str) and value['room_id']):
                    self.room_id = value['room_id']
        except (ValueError, TypeError, AttributeError):
            return
        if self.name == 'daily-bonus' and self.user_id and flow.request.method == 'PUT' and path == f'/v10/wallet/{self.user_id}':
            def change(wallet):
                """校验钱包币种列表后按当前视觉场景修改指定币种展示余额。"""
                currencies = wallet.get('currencies')
                if not isinstance(currencies, list):
                    raise ValueError('Missing currencies')
                for currency in currencies:
                    if currency.get('code') == 'coin':
                        currency['balance'] = '1000'
                return True
            patch_result(flow, change)

    def websocket_message(self, flow):
        """处理当前场景的 WebSocket 读取与支付隔离，保留无关消息。"""
        if ((self.name not in ('slot', 'matching', 'mall') and not self.visual)
                or not is_staging(flow.request.host) or not flow.websocket):
            return
        message = flow.websocket.messages[-1]
        if not message.from_client or not message.is_text or message.injected:
            return
        forward, replies, handled = [], [], False
        for line in message.text.split('\n'):
            try:
                frame, payload, path = parse_websocket_command(line)
            except (ValueError, TypeError, AttributeError):
                forward.append(line)
                continue
            matching = self.name == 'matching' and path in MATCHING_PATHS
            slot = self.name == 'slot' and re.fullmatch(r'/v2/slot_machine/user/[^/]+/(energy|spin)', path)
            payment = self.blocks_payment(path, payload.get('method'))
            if frame.get('method') != 9 or not (matching or slot or payment):
                forward.append(line)
                continue
            handled = True
            answer = {'ok': True, 'result': {}}
            if payment:
                answer = {'ok': False, 'error': 'fixture_payment_forbidden'}
            elif slot:
                answer = self.slot_reply(path)
            else:
                self.requests += 1
            if 'id' in frame:
                replies.append({'id': frame['id'], 'result': {'data': answer}})
        if not handled:
            return
        message.content = '\n'.join(forward).encode()
        if not any(line.strip() for line in forward):
            message.drop()
        if replies:
            ctx.master.commands.call('inject.websocket', flow, True,
                                     '\n'.join(json.dumps(reply) for reply in replies).encode(), True)

    def slot_reply(self, path):
        """记录老虎机读取并按用户、路径返回当前场景结果。"""
        self.requests += 1
        self.observed.append('9:' + re.sub(r'user/[^/]+', 'user/current', path))
        if not self.user_id or not path.startswith(f'/v2/slot_machine/user/{self.user_id}/'):
            return {'ok': False, 'error': 'fixture_owner_mismatch'}
        spin = path.endswith('/spin')
        if spin:
            self.spins += 1
        else:
            self.energy_reads += 1
        return self.slot_result(spin)

    def slot_result(self, spin):
        """按旋转与能量阶段构造老虎机能量、工厂和奖励数据。"""
        energy = {'user_energy': {'total_energy': 0}, 'energy_factory': {
            'capacity': 50, 'quantity': 50, 'remaining_production_time': '00:00:00'}}
        if spin and self.phase == 'exhausted':
            return {'ok': False, 'error': 'energy_not_enough', 'error_description': 'No energy'}
        if spin:
            currency = self.phase if self.phase in ('coin', 'currency_diamond', 'energy') else 'coin'
            energy = {**copy.deepcopy(energy), 'outcome': [currency] * 3, 'reward': {
                'outcome_pattern': 'three', 'prize': {'coin': 100 if currency == 'coin' else 0,
                'diamond': 5 if currency == 'currency_diamond' else 0, 'energy': 10 if currency == 'energy' else 0}}}
        return {'ok': True, 'result': energy}


addons = [ScenarioFixtures(), TlsHandshakeRecovery()]
