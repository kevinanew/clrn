"""验证真实 upstream TLS 钩子、握手等待以及脱敏容量。"""
import http.client
import json
from pathlib import Path
import socket
import ssl
import subprocess
import tempfile
import threading
import time
import unittest
from types import SimpleNamespace
from mitmproxy import connection
from connection_diagnostics import ConnectionDiagnostics
from tls_connection_diagnostics import tls_reason
import test_release_lifecycle_integration as lifecycle
from test_release_lifecycle_integration import start_proxy, stop


class TlsDiagnosticsTests(unittest.TestCase):
    """独立连接编号及快照边界。"""

    def test_fixed_reasons_and_missing_identity(self):
        """未知连接不能保存起点，未知错误也不能变成猜测的分类。"""
        for raw, safe in [('connection reset by peer', 'tls-connection-reset'),
                          ('connection timed out', 'timeout'), ('connection closed', 'tls-connection-closed'),
                          ('Certificate verify failed: synthetic-secret', 'tls-certificate'),
                          ('synthetic-secret connection timed out', 'detail-withheld')]:
            self.assertEqual(tls_reason(raw), safe)
        diagnostics = ConnectionDiagnostics()
        data = SimpleNamespace(conn=SimpleNamespace(id='synthetic-secret', address=None, error='timeout'),
                               context=SimpleNamespace(client=SimpleNamespace(id='synthetic-secret')))
        diagnostics.tls_start_server(data)
        diagnostics.tls_failed_server(data)
        self.assertEqual(diagnostics.events[-1]['upstreamConnectionId'], 'unavailable')
        self.assertEqual(diagnostics.events[-1]['elapsedMs'], 'unavailable')
        self.assertFalse(diagnostics.tls_connections.pending)
        self.assertNotIn('synthetic-secret', json.dumps(diagnostics.snapshot()))

    def test_concurrent_capacity_disconnect_and_unknown(self):
        """并发连接、溢出和未观察起点不产生猜测的归属。"""
        diagnostics = ConnectionDiagnostics()
        client = connection.Client(peername=('127.0.0.1', 1000), sockname=('127.0.0.1', 2000))
        servers = [connection.Server(address=('synthetic-secret.invalid', 443)) for _ in range(101)]
        for server in servers:
            diagnostics.tls_start_server(SimpleNamespace(conn=server, context=SimpleNamespace(client=client)))
        snapshot = diagnostics.snapshot()
        self.assertEqual(snapshot['dropped'], 1)
        self.assertEqual(sum(event['event'] == 'proxy.tls-pending' for event in snapshot['events']), 100)
        self.assertEqual(len(diagnostics.snapshot()['events']), len(snapshot['events']))
        diagnostics.tls_established_server(SimpleNamespace(conn=servers[0], context=SimpleNamespace(client=client)))
        self.assertEqual(diagnostics.events[-1]['elapsedMs'], 'unavailable')
        diagnostics.server_disconnected(SimpleNamespace(server=servers[-1], client=client))
        self.assertEqual(diagnostics.events[-1]['event'], 'proxy.tls-disconnected')
        self.assertEqual(diagnostics.events[-1]['upstreamConnectionId'], servers[-1].id)
        servers[1].error = 'unknown synthetic-password raw error'
        diagnostics.tls_failed_server(SimpleNamespace(conn=servers[1], context=SimpleNamespace(client=client)))
        self.assertEqual(diagnostics.events[-1]['reason'], 'detail-withheld')
        self.assertNotIn('synthetic-', json.dumps(diagnostics.snapshot()))


class ActualTlsDiagnosticsTests(unittest.TestCase):
    """通过生产插件和真实本地 TLS 对照服务验证钩子。"""
    wait_for = lifecycle.ReleaseLifecycleIntegrationTests.wait_for
    diagnostics = lifecycle.ReleaseLifecycleIntegrationTests.diagnostics

    def listener(self):
        """分配独立的回环 TCP 监听。"""
        listener = socket.socket()
        listener.bind(('127.0.0.1', 0))
        listener.listen()
        listener.settimeout(10)
        self.addCleanup(listener.close)
        return listener

    def certificate(self, directory, name):
        """生成仅供隔离测试使用的自签名证书。"""
        cert = directory / f'{name}.pem'
        key = directory / f'{name}.key'
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                        '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1',
                        '-out', str(cert), '-keyout', str(key)], check=True, capture_output=True)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        return cert, context

    def serve_tls(self, listener, context):
        """在真实握手之后返回 HTTP，证书拒绝会结束连接。"""
        with listener.accept()[0] as raw:
            raw.settimeout(10)
            try:
                with context.wrap_socket(raw, server_side=True) as tls:
                    tls.recv(4096)
                    tls.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK')
            except ssl.SSLError:
                pass

    def start_thread(self, target, *args):
        """运行隔离服务并确保测试结束前收回线程。"""
        thread = threading.Thread(target=target, args=args, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 12)
        return thread

    def request(self, port, upstream):
        """通过真实 HTTP CONNECT 建立客户端 TLS，再发起上游请求。"""
        client = http.client.HTTPSConnection('127.0.0.1', port, timeout=8,
                                             context=ssl._create_unverified_context())
        try:
            client.set_tunnel('127.0.0.1', upstream)
            client.request('GET', '/node/v1/status', headers={'Authorization': 'Bearer synthetic-secret'})
            response = client.getresponse()
            response.read()
            return response.status
        finally:
            client.close()

    def test_real_success_stalled_then_closed_and_certificate_failure(self):
        """真实成功、等待并关闭、证书失败分别生成实际钩子与关联编号。"""
        directory = Path(self.enterContext(tempfile.TemporaryDirectory(prefix='clrn-tls-')))
        cert, trusted = self.certificate(directory, 'trusted')
        _, untrusted = self.certificate(directory, 'untrusted')
        self.log_path = directory / 'process.log'
        logs = self.enterContext(self.log_path.open('w'))
        port, proxy = start_proxy(directory, logs, extra_options=(
            '--set', f'ssl_verify_upstream_trusted_ca={cert}'))
        self.addCleanup(stop, proxy)
        # 等待真实代理控制入口就绪。
        self.wait_for(lambda: self.diagnostics(port) or True, [proxy])
        success = self.listener()
        self.start_thread(self.serve_tls, success, trusted)
        self.assertEqual(self.request(port, success.getsockname()[1]), 200)
        events = self.diagnostics(port)
        established = next(event for event in events if event['event'] == 'proxy.tls-established')
        self.assertIsInstance(established['elapsedMs'], int)
        self.assertTrue(any(event['event'] == 'proxy.tls-start' and
                            event['upstreamConnectionId'] == established['upstreamConnectionId'] for event in events))
        failed = self.listener()
        self.start_thread(self.serve_tls, failed, untrusted)
        self.assertEqual(self.request(port, failed.getsockname()[1]), 502)
        failure = next(event for event in self.diagnostics(port) if event['event'] == 'proxy.tls-failed')
        self.assertEqual(failure['reason'], 'tls-certificate')
        self.assertNotEqual(failure['upstreamConnectionId'], established['upstreamConnectionId'])
        stalled = self.listener()
        result = []
        # 在后台发起真实 HTTPS 请求以便并发读取快照。
        self.start_thread(lambda: result.append(self.request(port, stalled.getsockname()[1])))
        with stalled.accept()[0] as raw:
            raw.settimeout(5)
            self.assertTrue(raw.recv(4096), '真实上游收到 TLS 数据')
            # 从真实代理快照查找正在握手的连接。
            pending = self.wait_for(lambda: next((event for event in self.diagnostics(port)
                                                   if event['event'] == 'proxy.tls-pending'), None), [proxy])
            time.sleep(0.05)
            again = next(event for event in self.diagnostics(port) if event['event'] == 'proxy.tls-pending')
            self.assertEqual(pending['upstreamConnectionId'], again['upstreamConnectionId'])
            self.assertGreaterEqual(again['elapsedMs'], pending['elapsedMs'])
            raw.shutdown(socket.SHUT_RDWR)
        # 等待同一实际连接的终态或独立断连。
        terminal = self.wait_for(lambda: next((event for event in self.diagnostics(port)
            if event['upstreamConnectionId'] == pending['upstreamConnectionId'] and
            event['event'] in ('proxy.tls-failed', 'proxy.tls-disconnected')), None), [proxy])
        self.assertIn(terminal['reason'], ('tls-connection-closed', 'unknown'))
        self.assertFalse(any(event['event'] == 'proxy.tls-pending' for event in self.diagnostics(port)))
        # 等待真实客户端观察最终响应。
        self.wait_for(lambda: result, [proxy])
        self.assertEqual(result, [502])
        output = json.dumps(self.diagnostics(port))
        for forbidden in ('127.0.0.1', 'synthetic-secret', 'synthetic-control', str(directory), 'Certificate verify failed'):
            self.assertNotIn(forbidden, output)
