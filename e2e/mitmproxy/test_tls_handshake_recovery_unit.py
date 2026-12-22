"""锁定版本 TLS 恢复的计时、身份、真实终态和兼容失败安全单测。"""
import os
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from mitmproxy import connection
from mitmproxy.proxy.layers.http import GetHttpConnection, HttpLayer
from mitmproxy.proxy.server_hooks import ServerConnectionHookData
from tls_handshake_recovery import TlsHandshakeRecovery, compatible, connection_key, PINNED_VERSION
import tls_handshake_recovery as recovery_module

HOST = 'node.fixture.invalid'
ADDRESS = (HOST, 443)


def pair():
    """创建真实 mitmproxy 客户端和已经 TCP 建连但尚无 TLS 的上游对象。"""
    client = connection.Client(peername=('127.0.0.1', 1), sockname=('127.0.0.1', 2),
                               state=connection.ConnectionState.OPEN)
    server = connection.Server(address=ADDRESS, timestamp_start=1, timestamp_tcp_setup=2, tls=True)
    server.state = connection.ConnectionState.OPEN
    return client, server


def data(client, server):
    """生成 TLS 生命周期钩子使用的实际两端对象。"""
    return SimpleNamespace(conn=server, context=SimpleNamespace(client=client))


def new_timer(*_arguments):
    """独立返回每次安排的可取消计时器。"""
    return Mock()


def transport():
    """使用显式受控的内部 task 和 writer 边界，保留真实连接对象。"""
    return SimpleNamespace(handler=SimpleNamespace(done=Mock(return_value=False)),
                           writer=SimpleNamespace(is_closing=Mock(return_value=False)))


def layer_for(client, server):
    """建立指定旧连接及另一个独立连接的 HTTP 池夹具。"""
    other = connection.Server(address=('other.fixture.invalid', 443), tls=True)
    return SimpleNamespace(context=SimpleNamespace(client=client, server=connection.Server(address=None)),
                           connections={server: object(), other: object()}, waiting_for_establishment={})


def request_for(address=ADDRESS, tls=True, via=None, protocol='tcp'):
    """使用实际 GetHttpConnection 匹配完整连接规格。"""
    return GetHttpConnection(address, tls, via, protocol)


class CompatibilityTests(unittest.TestCase):
    """不支持的私有版本和结构必须拒绝安装。"""

    def test_locked_version_and_signature_mismatch(self):
        """版本和实际函数签名改变时关闭兼容入口，且不改写核心。"""
        self.assertTrue(compatible())
        original = HttpLayer.get_connection
        master = SimpleNamespace(shutdown=Mock())
        recovery = TlsHandshakeRecovery()
        self.addCleanup(recovery.done)
        with patch.object(recovery_module.ctx, 'master', master, create=True):
            with patch.object(recovery_module.metadata, 'version', return_value='12.2.4'):
                self.assertFalse(compatible())
                recovery.running()
            self.assertIs(HttpLayer.get_connection, original)
            self.assertIsNone(recovery.wrapper)
            master.shutdown.assert_called_once_with()
            with patch.object(recovery_module.metadata, 'version', return_value=PINNED_VERSION), \
                    patch.object(HttpLayer, 'get_connection', Mock()):
                self.assertFalse(compatible())


class RecoveryTests(unittest.TestCase):
    """通过真实连接对象和受控计时器验证私有兼容路径的精确作用域。"""

    def setUp(self):
        """每例隔离环境、核心包装和内部连接表。"""
        self.enterContext(patch.dict(os.environ, {'MITMPROXY_API_HOSTS': f'["{HOST}"]'}))
        self.loop = Mock()
        self.loop.call_later.side_effect = new_timer
        self.enterContext(patch.object(recovery_module.asyncio, 'get_running_loop', return_value=self.loop))
        self.proxy = SimpleNamespace(connections={})
        self.master = SimpleNamespace(addons=SimpleNamespace(get=Mock(return_value=self.proxy)), shutdown=Mock())
        self.enterContext(patch.object(recovery_module.ctx, 'master', self.master, create=True))
        self.recovery = TlsHandshakeRecovery()
        self.recovery.running()
        self.addCleanup(self.recovery.done)

    def start(self, client=None, server=None):
        """返回真实 pending 记录和精确 transport 对应的受控 handler。"""
        if client is None:
            client, server = pair()
        handler = SimpleNamespace(client=client, transports={server: transport()}, close_connection=Mock())
        self.proxy.connections[client.id] = handler
        self.recovery.tls_start_server(data(client, server))
        key = connection_key(client, server)
        return client, server, key, self.recovery.pending[key], handler

    def finalized(self):
        """模拟本次定时关闭及核心实际 TLS 失败、TCP 结束钩子。"""
        client, server, key, record, handler = self.start()
        self.recovery.expire(key, record)
        handler.close_connection.assert_called_once_with(server)
        server.error = 'connection closed'
        server.state = connection.ConnectionState.CLOSED
        server.timestamp_end = 4
        self.recovery.tls_failed_server(data(client, server))
        self.recovery.server_disconnected(ServerConnectionHookData(server, client))
        self.assertTrue(record.finalized)
        return client, server, key, record

    def test_timer_single_registration_and_all_terminal_hooks_cancel(self):
        """重复开始、成功、失败、TCP断开和客户端断开均保持计时器一致。"""
        for terminal in ('established', 'failed', 'server', 'client'):
            with self.subTest(terminal=terminal):
                self.loop.call_later.reset_mock()
                client, server, key, record, handler = self.start()
                self.recovery.tls_start_server(data(client, server))
                self.loop.call_later.assert_called_once_with(8, self.recovery.expire, key, record)
                self.finish_terminal(terminal, client, server)
                self.assertNotIn(key, self.recovery.pending)
                record.timer.cancel.assert_called_once_with()
                self.recovery.expire(key, record)
                handler.close_connection.assert_not_called()
                self.assertNotIn(key, self.recovery.expired)

    def finish_terminal(self, terminal, client, server):
        """对目标连接执行对应真实生命周期钩子。"""
        if terminal == 'established':
            self.recovery.tls_established_server(data(client, server))
        elif terminal == 'failed':
            server.error = 'Certificate verify failed: synthetic'
            self.recovery.tls_failed_server(data(client, server))
            self.assertEqual(server.error, 'Certificate verify failed: synthetic')
        elif terminal == 'server':
            self.recovery.server_disconnected(ServerConnectionHookData(server, client))
        else:
            self.recovery.client_disconnected(client)

    def test_stale_callback_and_same_uuid_replacement_cannot_consume_pending(self):
        """取消后同键新记录不得被旧回调或伪同UUID终态消费。"""
        client, server, key, first, handler = self.start()
        self.recovery.cancel(client, server)
        replacement_client, replacement_server = pair()
        replacement_client.id, replacement_server.id = client.id, server.id
        _, _, _, second, new_handler = self.start(replacement_client, replacement_server)
        self.recovery.tls_established_server(data(client, server))
        self.recovery.tls_failed_server(data(client, server))
        self.recovery.server_disconnected(ServerConnectionHookData(server, client))
        self.recovery.client_disconnected(client)
        self.recovery.expire(key, first)
        self.assertIs(self.recovery.pending[key], second)
        handler.close_connection.assert_not_called()
        new_handler.close_connection.assert_not_called()
        self.recovery.expire(key, second)
        new_handler.close_connection.assert_called_once_with(replacement_server)
        self.assertIs(self.recovery.expired[key], second)

    def test_expiry_requires_actual_transport_and_valid_structure(self):
        """缺失、伪同UUID、已结束/关闭和内部关闭失败均拒绝清缓存。"""
        for kind in ('missing-handler', 'wrong-client', 'same-server-id', 'task-done', 'writer-closing', 'close-raises'):
            with self.subTest(kind=kind):
                client, server, key, record, handler = self.start()
                actual = handler.transports[server]
                if kind == 'missing-handler':
                    self.proxy.connections.pop(client.id)
                elif kind == 'wrong-client':
                    fake, _ = pair()
                    fake.id = client.id
                    handler.client = fake
                elif kind == 'same-server-id':
                    _, fake = pair()
                    fake.id = server.id
                    handler.transports = {fake: actual}
                elif kind == 'task-done':
                    actual.handler.done.return_value = True
                elif kind == 'writer-closing':
                    actual.writer.is_closing.return_value = True
                else:
                    handler.close_connection.side_effect = RuntimeError('changed transport structure')
                self.recovery.expire(key, record)
                self.assertNotIn(key, self.recovery.expired)
                self.assertNotIn(key, self.recovery.pending)
                if kind == 'close-raises':
                    handler.close_connection.assert_called_once_with(server)
                else:
                    handler.close_connection.assert_not_called()

    def test_expiry_refuses_transport_already_established_or_closed(self):
        """不可终止已经握手、已退出、未建 TCP 或已有明确错误的连接。"""
        for attr, value in (('timestamp_tls_setup', 3), ('timestamp_end', 4), ('timestamp_tcp_setup', None),
                            ('error', 'Certificate verify failed: synthetic'), ('state', connection.ConnectionState.CLOSED)):
            with self.subTest(attr=attr):
                _, server, key, record, handler = self.start()
                setattr(server, attr, value)
                self.recovery.expire(key, record)
                handler.close_connection.assert_not_called()
                self.assertNotIn(key, self.recovery.expired)
        _, _, key, record, handler = self.start()
        record.address = ('not-same.fixture.invalid', 443)
        self.recovery.expire(key, record)
        handler.close_connection.assert_not_called()
        self.assertNotIn(key, self.recovery.expired)

    def test_unlisted_address_does_not_start_timer(self):
        """配置主机严格匹配，缺失名单 or 前缀相似不能启用恢复。"""
        client, server = pair()
        with patch.dict(os.environ, {'MITMPROXY_API_HOSTS': '["other.fixture.invalid"]'}):
            self.recovery.tls_start_server(data(client, server))
        self.assertFalse(self.recovery.pending)
        self.loop.call_later.assert_not_called()

    def test_expired_connection_evicts_only_after_real_finalization_and_matching_new_request(self):
        """同实际两端、完整连接规格、真实断连和已结算等待同时满足才能淘汰。"""
        client, server, key, record = self.finalized()
        layer = layer_for(client, server)
        wrong_events = (request_for(('other.fixture.invalid', 443)), request_for((HOST, 444)),
                        request_for(tls=False), request_for(via=('http', ('other.fixture.invalid', 8080))),
                        request_for(protocol='udp'))
        for event in wrong_events:
            self.recovery.evict_closed(layer, event)
            self.assertIn(server, layer.connections)
        good = request_for()
        layer.waiting_for_establishment[server] = [good]
        self.recovery.evict_closed(layer, good)
        self.assertIn(server, layer.connections)
        layer.waiting_for_establishment.clear()
        other_client, _ = pair()
        other_client.id = client.id
        layer.context.client = other_client
        self.recovery.evict_closed(layer, good)
        self.assertIn(server, layer.connections)
        layer.context.client = client
        layer.context.server = server
        self.recovery.evict_closed(layer, good)
        self.assertIn(server, layer.connections)
        layer.context.server = connection.Server(address=None)
        _, fake = pair()
        fake.id = server.id
        layer.connections = {fake: object()}
        self.recovery.evict_closed(layer, good)
        self.assertIn(fake, layer.connections)
        layer = layer_for(client, server)
        self.recovery.evict_closed(layer, good)
        self.assertNotIn(server, layer.connections)
        self.assertNotIn(key, self.recovery.expired)
        self.assertEqual(len(layer.connections), 1)
        self.assertEqual(server.error, 'connection closed')

    def test_never_evict_certificate_failed_or_unfinalized_connection(self):
        """没有真实TCP结束、曾成功TLS或证书失败均不可清旧连接。"""
        for condition in ('unfinalized', 'missing-end', 'established', 'certificate'):
            with self.subTest(condition=condition):
                client, server, key, record = self.finalized()
                self.make_unsafe(condition, server, record)
                layer = layer_for(client, server)
                self.recovery.evict_closed(layer, request_for())
                self.assertIn(server, layer.connections)
                self.assertIn(key, self.recovery.expired)
        client, server, key, _ = self.finalized()
        server.error = 'Certificate verify failed: synthetic'
        self.recovery.tls_failed_server(data(client, server))
        self.assertNotIn(key, self.recovery.expired)
        self.assertEqual(server.error, 'Certificate verify failed: synthetic')

    def make_unsafe(self, condition, server, record):
        """分别移除阶段最终证据或置为不可淘汰的真实错误。"""
        if condition == 'unfinalized':
            record.finalized = False
        elif condition == 'missing-end':
            server.timestamp_end = None
        elif condition == 'established':
            server.timestamp_tls_setup = 3
        else:
            server.error = 'Certificate verify failed: synthetic'

    def test_done_cancels_pending_clears_expired_and_restores_only_own_wrapper(self):
        """关闭 addon 后回收所有记录，保留第三方兼容包装。"""
        _, _, _, record, _ = self.start()
        self.finalized()
        original = self.recovery.original
        self.recovery.done()
        record.timer.cancel.assert_called_once_with()
        self.assertFalse(self.recovery.pending)
        self.assertFalse(self.recovery.expired)
        self.assertIs(HttpLayer.get_connection, original)
        self.recovery.running()
        with patch.object(HttpLayer, 'get_connection', Mock()) as external:
            self.recovery.done()
            self.assertIs(HttpLayer.get_connection, external)
        HttpLayer.get_connection = original

    def test_client_disconnected_clears_only_exact_client_expired_records(self):
        """其他同编号客户端退出不能清除本客户端已确认的超时标记。"""
        client, _, key, _ = self.finalized()
        other, _ = pair()
        other.id = client.id
        self.recovery.client_disconnected(other)
        self.assertIn(key, self.recovery.expired)
        self.recovery.client_disconnected(client)
        self.assertNotIn(key, self.recovery.expired)

    def test_server_disconnection_without_timestamp_refuses_finalization(self):
        """无实际 TCP 结束时间的钩子不能生成可淘汰的旧失败连接。"""
        client, server, key, record, _ = self.start()
        self.recovery.expire(key, record)
        server.state = connection.ConnectionState.CLOSED
        server.error = 'connection closed'
        self.recovery.tls_failed_server(data(client, server))
        self.recovery.server_disconnected(ServerConnectionHookData(server, client))
        self.assertNotIn(key, self.recovery.expired)
        layer = layer_for(client, server)
        self.recovery.evict_closed(layer, request_for())
        self.assertIn(server, layer.connections)

    def test_capacity_drops_only_tracking_and_never_evicts_untracked_cache(self):
        """计时与已结束标记容量有限，淘汰诊断标记不能变成强行清缓存。"""
        with patch.object(recovery_module, 'MAX_CONNECTIONS', 2):
            first_client, first_server, first_key, first, _ = self.start()
            _, _, _, second, _ = self.start()
            third_client, third_server = pair()
            self.recovery.tls_start_server(data(third_client, third_server))
            self.assertEqual(len(self.recovery.pending), 2)
            self.assertNotIn(connection_key(third_client, third_server), self.recovery.pending)
            self.recovery.expire(first_key, first)
            first_server.state = connection.ConnectionState.CLOSED
            first_server.error = 'connection closed'
            first_server.timestamp_end = 3
            self.recovery.server_disconnected(ServerConnectionHookData(first_server, first_client))
            self.recovery.cancel(second.client, second.server)
            self.finalized()
            self.finalized()
            self.assertEqual(len(self.recovery.expired), 2)
            self.assertNotIn(first_key, self.recovery.expired)
            layer = layer_for(first_client, first_server)
            self.recovery.evict_closed(layer, request_for())
            self.assertIn(first_server, layer.connections)

    def test_wrapper_delegates_original_once_and_respects_reuse_false(self):
        """包装只在独立可复用请求入口清旧标记，原连接逻辑每次仍执行一次。"""
        client, server = pair()
        layer, event = layer_for(client, server), request_for()
        with patch.object(self.recovery, 'original', return_value=()) as original, \
                patch.object(self.recovery, 'evict_closed') as evict:
            self.assertEqual(list(self.recovery.wrapper(layer, event, reuse=False)), [])
            original.assert_called_once_with(layer, event, reuse=False)
            evict.assert_not_called()
            original.reset_mock()
            self.assertEqual(list(self.recovery.wrapper(layer, event)), [])
            evict.assert_called_once_with(layer, event)
            original.assert_called_once_with(layer, event, reuse=True)
