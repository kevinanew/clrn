"""测试隔离牌桌断线夹具只能关闭当前已创建房间的测试连接。"""

import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

with patch.dict(os.environ, {'MITMPROXY_CONTROL_TOKEN': 'public-test-value'}):
    from game_socket_recovery import GameSocketRecovery

ROOM = '00000000-0000-4000-8000-000000000001'
GAME_SOCKET = '/v2/centrifugo/connection/websocket'


def created_room(game_type):
    """构造现有真实建房请求与成功响应的最小测试数据。"""
    return SimpleNamespace(
        request=SimpleNamespace(
            method='POST', host='staging.fixture.invalid', path='/v3/pay_action/do',
            json=Mock(return_value={'action_url': {'method': 'POST', 'path': '/v2/building/$building_id$/room'},
                                    'action_json': {'game_type': game_type}}),
        ),
        response=SimpleNamespace(status_code=200, json=Mock(return_value={'ok': True, 'result': {'room_id': ROOM}})),
    )


def socket(connection_id, socket_path=GAME_SOCKET):
    """构造一个不包含消息或认证字段的客户端连接。"""
    return SimpleNamespace(
        request=SimpleNamespace(host='staging.fixture.invalid', path=socket_path, http_version='HTTP/1.1'),
        client_conn=SimpleNamespace(id=connection_id),
    )


class GameSocketRecoveryTest(unittest.TestCase):
    """验证限定当前测试房、建立时机和代理内实际存活连接。"""

    @patch('game_socket_recovery.is_staging', return_value=True)
    def test_accepts_texas_request_game_type(self, _is_staging):
        """德州入口类型与真实建房请求类型允许使用不同的既有值。"""
        with patch.dict(os.environ, {'MITMPROXY_CONTROL_TOKEN': 'public-test-value'}):
            addon = GameSocketRecovery()
        addon.command('/recovery/arm', {'gameType': 'texas_react_native'})
        addon.response(created_room('texas_holdem'))
        self.assertTrue(addon.status()['roomObserved'])

    @patch('game_socket_recovery.is_staging', return_value=True)
    def test_ignores_previous_connections_and_requires_a_real_room(self, _is_staging):
        """拒绝关闭错误房间，且不会收集来自其他游戏或路径的连接。"""
        with patch.dict(os.environ, {'MITMPROXY_CONTROL_TOKEN': 'public-test-value'}):
            addon = GameSocketRecovery()
        addon.command('/recovery/arm', {'gameType': 'zhajinhua'})
        addon.websocket_start(socket('already-open'))
        addon.response(created_room('texas_react_native'))
        self.assertIsNone(addon.room_id)

        addon.response(created_room('zhajinhua'))
        addon.websocket_start(socket('other-path', '/elsewhere'))
        addon.websocket_start(socket('closed'))
        addon.websocket_end(socket('closed'))
        candidate = socket('room-connection')
        addon.websocket_start(candidate)
        self.assertEqual(list(addon.sockets), [candidate.client_conn.id])
        with self.assertRaises(ValueError):
            addon.command('/recovery/disconnect', {'roomId': 'other-room'})

        own_handler = Mock()
        unrelated_handler = Mock()
        server = SimpleNamespace(connections={'room-connection': own_handler, 'already-open': unrelated_handler})
        with patch('game_socket_recovery.ctx.master', SimpleNamespace(addons={'proxyserver': server}), create=True):
            addon.command('/recovery/disconnect', {'roomId': ROOM})
        own_handler.close_connection.assert_called_once_with(candidate.client_conn)
        unrelated_handler.close_connection.assert_not_called()
        self.assertEqual(addon.status()['closedSockets'], 1)
        addon.websocket_start(socket('recovery-connection'))
        self.assertFalse(addon.sockets)
