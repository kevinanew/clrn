"""独立真实反馈：上游 TLS 挂起后，同一 H2 下游上的新读取应能够建立新连接。"""

from pathlib import Path
import tempfile
import time
import unittest

from tls_recovery_fixture import H2Client, H2Origin, emit, make_certificate, start_proxy, stop_proxy, wait_proxy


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
                self.assertIsNone(client.options('首个挂起后的读取', 10))
                time.sleep(3.5)
                emit('预期：同一 H2 物理连接上独立新流恢复为 204，原请求不得重放')
                actual = client.options('原恢复入口的新独立读取', 3)
                self.assertGreater(origin.hanging_bytes, 0)
                self.assertEqual(origin.requests[:1], [(1, 'OPTIONS')])
                self.assertEqual(actual, '204', '新读取仍卡在原 TLS 连接')
                self.assertTrue(origin.hanging_closed.is_set(), '旧挂起连接未真实关闭')
                self.assertEqual(origin.requests, [(1, 'OPTIONS'), (3, 'OPTIONS')])
