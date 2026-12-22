"""真实集成回归：上游 TLS 超时后，同一 H2 下游的新读取应能够建立新连接。"""

from concurrent.futures import ThreadPoolExecutor
import http.client
import json
from pathlib import Path
import tempfile
import time
import unittest

from tls_recovery_fixture import (H2Client, H2Origin, WebSocketOrigin, emit, make_certificate,
                                  start_proxy, stop_proxy, wait_proxy, websocket_text)


class TlsHandshakeRecovery(unittest.TestCase):
    """按实际浏览器的超时/独立恢复操作复现代理连接等待。"""

    def test_reopen_uses_fresh_upstream_after_stalled_handshake(self):
        """首正常连接关闭后，下一条 TLS 握手挂起；独立新流不得复用失败缓存。"""
        with tempfile.TemporaryDirectory(prefix='clrn-tls-recovery-') as directory:
            root = Path(directory)
            cert, key = make_certificate(root, 'trusted-origin')
            origin = H2Origin(cert, key, hang_second=True)
            self.addCleanup(origin.close)
            with (root / 'proxy.log').open('w') as logs:
                process, port, ca = start_proxy(root, cert, logs)
                self.addCleanup(stop_proxy, process)
                wait_proxy(process, port, ca)
                client = H2Client(port, origin.port, ca)
                self.addCleanup(client.close)
                self.assertEqual(client.options('首次正常健康读取', 5), '204')
                time.sleep(0.7)
                self.assertEqual(client.options('首个挂起后的读取', 10), '502', '首个失败必须在原10秒内明确返回真实错误')
                time.sleep(3.5)
                emit('预期：同一 H2 物理连接上独立新流恢复为 204，原请求不得重放')
                actual = client.options('原恢复入口的新独立读取', 3)
                self.assertGreater(origin.hanging_bytes, 0)
                self.assertEqual(origin.requests[:1], [(1, 'OPTIONS')])
                self.assertEqual(actual, '204', '新读取仍卡在原 TLS 连接')
                self.assertTrue(origin.hanging_closed.is_set(), '旧挂起连接未真实关闭')
                self.assertEqual(origin.requests, [(1, 'OPTIONS'), (3, 'OPTIONS')])

    def new_origin(self, cert, key, **options):
        """独立创建并登记真实 TLS 源站清理。"""
        origin = H2Origin(cert, key, **options)
        self.addCleanup(origin.close)
        return origin

    def read_independent(self, port, origin, ca, name):
        """使用同代理上的独立客户端进行真实读取。"""
        client = H2Client(port, origin.port, ca)
        try:
            return client.options(name, 20)
        finally:
            client.close()

    def verify_untrusted(self, port, origin, ca):
        """真实不可信证书失败不能被兼容处理重新建立或伪造成功。"""
        client = H2Client(port, origin.port, ca)
        try:
            first = client.options('并发不可信证书首次读取', 5)
            second = client.options('并发不可信证书独立后续读取', 5)
            return first, second
        finally:
            client.close()

    def test_deadline_keeps_healthy_concurrent_connections_and_certificate_failure(self):
        """同一代理中实际慢 HTTP、WSS、临界握手和证书失败全部保留真实行为。"""
        with tempfile.TemporaryDirectory(prefix='clrn-tls-concurrent-') as directory:
            root = Path(directory)
            cert, key = make_certificate(root, 'trusted-origin')
            bad_cert, bad_key = make_certificate(root, 'untrusted-origin')
            target = self.new_origin(cert, key, hang_second=True)
            slow = self.new_origin(cert, key, response_delay=11)
            near = self.new_origin(cert, key, handshake_delay=7.0, response_delay=2)
            untrusted = self.new_origin(bad_cert, bad_key)
            websocket = WebSocketOrigin(cert, key, delay=11)
            self.addCleanup(websocket.close)
            log_file = root / 'proxy.log'
            with log_file.open('w') as logs:
                process, port, ca = start_proxy(root, cert, logs)
                self.addCleanup(stop_proxy, process)
                wait_proxy(process, port, ca)
                client = H2Client(port, target.port, ca)
                self.addCleanup(client.close)
                self.assertEqual(client.options('并发目标连接首次健康读取', 5), '204')
                with ThreadPoolExecutor(max_workers=4) as executor:
                    slow_read = executor.submit(self.read_independent, port, slow, ca, '并发已经建立 TLS 的慢读取')
                    near_read = executor.submit(self.read_independent, port, near, ca, '并发临界时间内成功 TLS 的读取')
                    ws_read = executor.submit(websocket_text, port, websocket.port, ca)
                    bad_read = executor.submit(self.verify_untrusted, port, untrusted, ca)
                    time.sleep(0.7)
                    self.assertEqual(client.options('并发目标 TLS 挂起读取', 10), '502')
                    time.sleep(0.5)
                    self.assertEqual(client.options('同 H2 新独立读取恢复', 5), '204')
                    self.assertEqual(slow_read.result(), '204')
                    self.assertEqual(near_read.result(), '204')
                    self.assertTrue(ws_read.result())
                    self.assertEqual(bad_read.result(), ('502', '502'))
                self.assertEqual(untrusted.requests, [])
                self.assertEqual(len(untrusted.connections), 1)
                self.assertEqual(target.requests, [(1, 'OPTIONS'), (3, 'OPTIONS')])
                self.assertEqual(slow.requests, [(1, 'OPTIONS')])
                self.assertEqual(near.requests, [(1, 'OPTIONS')])
                self.assertTrue(target.hanging_closed.is_set())
                events = self.diagnostics(port)
                closed = [event for event in events if event['event'] == 'proxy.tls-deadline-close']
                evicted = [event for event in events if event['event'] == 'proxy.tls-failed-cache-evicted']
                self.assertEqual(len(closed), 1)
                self.assertEqual(len(evicted), 1)
                self.assertEqual(closed[0]['upstreamConnectionId'], evicted[0]['upstreamConnectionId'])
                self.assertEqual(closed[0]['connectionId'], evicted[0]['connectionId'])
                self.assertEqual(closed[0]['timeoutMs'], 8000)
                certificates = [event for event in events if event.get('reason') == 'tls-certificate']
                self.assertEqual(len(certificates), 1)
                self.assertNotEqual(certificates[0]['upstreamConnectionId'], closed[0]['upstreamConnectionId'])

    def diagnostics(self, port):
        """使用代理既有真实鉴权控制入口读取已脱敏事件。"""
        client = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
        try:
            client.request('GET', 'http://test-mitmproxy.invalid/diagnostics',
                           headers={'X-E2E-Control-Token': 'isolated-test'})
            response = client.getresponse()
            self.assertEqual(response.status, 200)
            return json.loads(response.read())['events']
        finally:
            client.close()
