"""真实测试牌桌的定向断线夹具，代理不读取 WebSocket 帧。"""

import os
from urllib.parse import urlsplit
from uuid import UUID

from mitmproxy import ctx
from connection_diagnostics import ConnectionDiagnostics
from response_overrides import is_staging
from visual_control import control, respond, route_request

GAME_TYPES = {
    'texas_react_native': {'texas_react_native', 'texas_holdem'},
    'zhajinhua': {'zhajinhua'},
}


class GameSocketRecovery:
    """真实建房响应为本次故障打开作用域，故障后继续正常转发。"""

    def __init__(self):
        """初始化隔离的控制认证和本次建房上下文。"""
        self.token = os.environ['MITMPROXY_CONTROL_TOKEN']
        self.scenario = 'visual-stable'
        self.proxied_requests = 0
        self.game_type = None
        self.room_id = None
        self.sockets = {}
        self.closed = 0
        self.diagnostics = ConnectionDiagnostics()

    def request(self, flow):
        """转发业务请求，只消费保留地址的控制流量。"""
        route_request(self, flow, self.diagnostics, is_staging)

    def control(self, flow):
        """走共享的受保护控制入口，命令不暴露在应用中。"""
        control(self, flow, respond, self.command, self.status)

    def command(self, path, body):
        """只允许房间创建前开始观察，创建后关闭一次本轮连接。"""
        if path == '/recovery/arm' and not self.game_type:
            game = body.get('gameType')
            if set(body) != {'gameType'} or game not in GAME_TYPES:
                raise ValueError('Unknown game')
            self.game_type = game
        elif path == '/recovery/disconnect' and set(body) == {'roomId'}:
            if not self.room_id or body['roomId'] != self.room_id or not self.sockets or self.closed:
                raise ValueError('Disconnect requires this test room')
            self.disconnect()
        else:
            raise ValueError('Unknown command')

    def status(self):
        """控制结果仅返回固定状态与数量。"""
        return {'proxiedRequests': self.proxied_requests, 'closedSockets': self.closed,
                'roomObserved': self.room_id is not None, 'openSockets': len(self.sockets)}

    def response(self, flow):
        """绑定当前已选游戏的真实建房成功响应，不修改响应。"""
        if (not self.game_type or self.room_id or not is_staging(flow.request.host)
                or flow.request.method != 'POST' or urlsplit(flow.request.path).path != '/v3/pay_action/do'
                or not flow.response or flow.response.status_code != 200):
            return
        try:
            request = flow.request.json()
            action = request['action_url']
            if (action['method'] != 'POST'
                    or action['path'] not in ('/v2/building/$building_id$/room', '/v2/building/<building_id>/room')
                    or request['action_json']['game_type'] not in GAME_TYPES[self.game_type]):
                return
            response = flow.response.json()
            if response['ok'] is True:
                self.room_id = str(UUID(response['result']['room_id']))
        except (ValueError, TypeError, AttributeError, KeyError):
            return

    def websocket_start(self, flow):
        """只定位真实建房后本隔离代理建立的游戏 WebSocket。"""
        if (self.room_id and not self.closed and is_staging(flow.request.host)
                and flow.request.http_version == 'HTTP/1.1'
                and urlsplit(flow.request.path).path == '/v2/centrifugo/connection/websocket'):
            self.sockets[flow.client_conn.id] = flow.client_conn

    def websocket_end(self, flow):
        """只保留仍然存活的连接。"""
        self.sockets.pop(flow.client_conn.id, None)

    def disconnect(self):
        """关闭此代理实际持有的活动客户端传输，随后恢复正常转发。"""
        proxy_server = ctx.master.addons.get('proxyserver')
        for connection in self.sockets.values():
            handler = proxy_server.connections.get(connection.id)
            if handler:
                handler.close_connection(connection)
                self.closed += 1
        self.sockets.clear()
        if not self.closed:
            raise ValueError('No live game WebSocket')


recovery = GameSocketRecovery()
addons = [recovery, recovery.diagnostics]
