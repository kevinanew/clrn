"""Shared control and request routing for visual test proxies."""

import json
import os
from urllib.parse import urlsplit
from mitmproxy import http

CONTROL_HOST = 'test-mitmproxy.invalid'


def respond(flow, data, status=200):
    """向视觉控制流写入 JSON 结果及跨域响应头。"""
    flow.response = http.Response.make(status, json.dumps(data).encode(), {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': flow.request.headers.get('Origin', '*'),
        'Access-Control-Allow-Credentials': 'true', 'Vary': 'Origin',
        'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': flow.request.headers.get('Access-Control-Request-Headers', ''),
    })


def respond_release_read_preflight(flow):
    """为调用方已限定的读取路径校验本地 Release 来源和请求头。"""
    if (flow.request.method != 'OPTIONS'
            or flow.request.headers.get('Access-Control-Request-Method') != 'GET'):
        return False
    try:
        release = urlsplit(os.environ.get('CLRN_RELEASE_WEB_URL', ''))
        if (release.scheme != 'http' or release.hostname != '127.0.0.1' or not release.port
                or release.username or release.password or release.path not in ('', '/')
                or release.query or release.fragment):
            return False
        origin = f'http://127.0.0.1:{release.port}'
    except ValueError:
        return False
    if flow.request.headers.get('Origin') != origin:
        return False
    requested_headers = flow.request.headers.get('Access-Control-Request-Headers', '')
    names = {name.strip().lower() for name in requested_headers.split(',')}
    if not names <= {'accept', 'accept-language', 'content-type', 'app-id', 'app-version', 'authorization'}:
        return False
    flow.response = http.Response.make(204, b'', {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET',
        'Access-Control-Allow-Headers': requested_headers,
        'Vary': 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
    })
    return True


def respond_gameplay_canned_messages(flow, room_id):
    """为当前静态牌局房间提供空快捷短语，防止背景读取干扰截图。"""
    if not room_id or urlsplit(flow.request.path).path != f'/v11/room_message/{room_id}/canned_message':
        return False
    if flow.request.method != 'GET':
        return respond_release_read_preflight(flow)
    respond(flow, {'ok': True, 'result': []})
    return True


def control(proxy, flow, respond, command, status):
    """验证视觉代理控制令牌并分发命令或状态读取。"""
    if flow.request.headers.get('X-E2E-Control-Token') != proxy.token:
        respond(flow, {'error': 'Forbidden'}, 403)
        return
    path = urlsplit(flow.request.path).path
    try:
        if flow.request.method == 'POST':
            command(path, json.loads(flow.request.content))
        elif flow.request.method != 'GET' or path != '/status':
            raise ValueError('Unknown command')
    except (ValueError, KeyError, TypeError, AttributeError):
        respond(flow, {'error': 'Invalid replay command'}, 400)
        return
    respond(flow, status())


def route_request(proxy, flow, diagnostics, is_staging):
    """优先处理控制及诊断流量，判断业务请求是否属于可处理来源。"""
    if flow.response:
        return False
    if flow.request.host == CONTROL_HOST:
        if flow.request.method == 'GET' and urlsplit(flow.request.path).path == '/diagnostics':
            diagnostics.control(flow)
        else:
            proxy.control(flow)
        return False
    proxy.proxied_requests += 1
    return proxy.scenario == 'visual-stable' and is_staging(flow.request.host)
