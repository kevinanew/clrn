"""验证价格预检和业务请求的真实代理观察边界。"""
import json
import unittest
from mitmproxy import connection, http
from mitmproxy.flow import Error
from connection_diagnostics import ConnectionDiagnostics
from test_network_faults import flow


class RenewalPreflightDiagnosticsTests(unittest.TestCase):
    """保留预检未终结流与真实连接，不推断未观察到的业务请求。"""

    def test_pending_preflight_observes_new_connection_and_cancel_independently(self):
        """价格 OPTIONS 可独立被取消，代理没有 POST 时不产生 POST。"""
        diagnostics = ConnectionDiagnostics()
        options = flow('https://api.invalid/v3/pay_action/batch/price?token=secret', 'OPTIONS')
        options.request.headers['Authorization'] = 'Bearer synthetic-secret'
        diagnostics.request(options)
        initial = diagnostics.snapshot()['events']
        self.assertEqual(initial[0]['upstreamConnectionId'], 'unavailable')
        self.assertEqual(initial[-1]['requestKind'], 'proxy-options')
        self.assertEqual(initial[-1]['preflightAssociation'], 'unknown')
        self.assertEqual(initial[-1]['response'], 'not-received')
        self.assertEqual(initial[-1]['status'], 'unavailable')
        self.assertEqual(initial[-1]['event'], 'proxy.pending')
        options.server_conn = connection.Server(address=('api.invalid', 443), tls=True)
        options.server_conn.timestamp_start = 1
        options.server_conn.timestamp_tcp_setup = 2
        pending = diagnostics.snapshot()['events'][-1]
        self.assertEqual(pending['phase'], 'room-tls-pending')
        self.assertEqual(pending['upstreamConnectionId'], str(options.server_conn.id))
        self.assertEqual(pending['requestId'], options.id)
        self.assertIsInstance(pending['elapsedMs'], int)
        again = diagnostics.snapshot()['events']
        self.assertEqual(len(again), len(initial))
        self.assertNotIn('proxy-post', json.dumps(again))
        self.assertNotIn('synthetic-secret', json.dumps(again))
        options.error = Error('stream reset by client (CANCEL)')
        diagnostics.error(options)
        terminal = diagnostics.snapshot()['events'][-1]
        self.assertEqual(terminal['event'], 'proxy.error')
        self.assertEqual(terminal['reason'], 'http2-stream-cancelled')
        self.assertEqual(terminal['requestKind'], 'proxy-options')
        self.assertEqual(terminal['response'], 'not-received')
        self.assertIsInstance(terminal['elapsedMs'], int)
        self.assertFalse(diagnostics.pending_prices)

    def test_normal_preflight_and_post_keep_independent_ids(self):
        """同一客户端的并发连接和成功响应不可充当预检因果标识。"""
        diagnostics = ConnectionDiagnostics()
        options = flow('https://api.invalid/v3/pay_action/batch/price', 'OPTIONS')
        post = flow('https://api.invalid/v3/pay_action/batch/price', 'POST')
        post.client_conn = options.client_conn
        diagnostics.request(options)
        diagnostics.request(post)
        post.server_conn.timestamp_start = 1
        post.server_conn.timestamp_tcp_setup = 2
        pending = diagnostics.snapshot()['events'][-2:]
        self.assertEqual(pending[0]['upstreamConnectionId'], 'unavailable')
        self.assertEqual(pending[1]['upstreamConnectionId'], str(post.server_conn.id))
        self.assertNotEqual(pending[0]['requestId'], pending[1]['requestId'])
        self.assertEqual([event['preflightAssociation'] for event in pending], ['unknown', 'unknown'])
        options.response = http.Response.make(204)
        diagnostics.response(options)
        post.response = http.Response.make(200, b'sensitive-result')
        diagnostics.response(post)
        complete = diagnostics.snapshot()['events'][-2:]
        self.assertEqual([event['event'] for event in complete], ['proxy.response', 'proxy.response'])
        self.assertEqual([event['status'] for event in complete], [204, 200])
        self.assertEqual([event['requestKind'] for event in complete], ['proxy-options', 'proxy-post'])
        self.assertFalse(diagnostics.pending_prices)
        self.assertNotIn('sensitive-result', json.dumps(complete))

    def test_options_and_post_share_capacity(self):
        """OPTIONS 和 POST 共用上限，非目标 OPTIONS 不占用。"""
        diagnostics = ConnectionDiagnostics()
        for index in range(101):
            method = 'POST' if index % 2 else 'OPTIONS'
            diagnostics.request(flow('https://api.invalid/v3/pay_action/batch/price', method))
        diagnostics.request(flow('https://api.invalid/v3/pay_action/do', 'OPTIONS'))
        self.assertEqual(len(diagnostics.pending_prices), 100)
        self.assertEqual(diagnostics.snapshot()['dropped'], 1)
