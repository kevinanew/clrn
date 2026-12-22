"""验证代理记录不泄露认证数据，且能区分本地模拟与真实上游响应。"""
import json
import unittest
from unittest.mock import patch
from mitmproxy import http
from mitmproxy.flow import Error
from mitmproxy.websocket import WebSocketData, WebSocketMessage
from connection_diagnostics import ConnectionDiagnostics, PATH_TEMPLATES, safe_path, safe_text, node_name
from test_network_faults import flow


class DiagnosticTests(unittest.TestCase):
    """验证连接诊断的路径语义、来源关联、容量与脱敏边界。"""
    def test_pending_renewal_price_preserves_observed_connection(self):
        """续时请求保留快照中的实际连接和响应阶段，重复快照不生成终态。"""
        from mitmproxy import connection
        diagnostics = ConnectionDiagnostics()
        request = flow('https://api.invalid/v3/pay_action/batch/price?token=synthetic-secret', 'POST')
        request.request.headers['Authorization'] = 'Bearer synthetic-secret'
        diagnostics.request(request)
        initial = diagnostics.snapshot()['events']
        self.assertEqual(initial[0]['upstreamConnectionId'], 'unavailable')
        self.assertEqual(initial[-1]['event'], 'proxy.pending')
        self.assertEqual(initial[-1]['status'], 'unavailable')
        self.assertEqual(initial[-1]['response'], 'not-received')
        self.assertEqual(initial[-1]['phase'], 'room-connect-not-started')
        request.server_conn = connection.Server(address=('api.invalid', 443))
        request.server_conn.timestamp_start = 1
        pending = diagnostics.snapshot()['events'][-1]
        self.assertEqual(pending['upstreamConnectionId'], str(request.server_conn.id))
        self.assertEqual(pending['phase'], 'room-tcp-pending')
        request.server_conn.timestamp_tcp_setup = 2
        pending = diagnostics.snapshot()['events'][-1]
        self.assertEqual(pending['phase'], 'room-transport-ready')
        self.assertEqual(pending['requestId'], request.id)
        self.assertEqual(len(diagnostics.events), 1)
        self.assertNotIn('synthetic-secret', json.dumps(diagnostics.snapshot()))
        request.response = http.Response.make(200, b'private-response')
        diagnostics.response(request)
        self.assertEqual([event['event'] for event in diagnostics.snapshot()['events']],
                         ['proxy.request', 'proxy.response'])
        self.assertNotIn('private-response', json.dumps(diagnostics.snapshot()))

    def test_pending_renewal_price_is_bounded_and_error_is_terminal(self):
        """并发流独立、有界，错误发生后不再报告 pending。"""
        diagnostics = ConnectionDiagnostics()
        for _ in range(101):
            request = flow('https://api.invalid/v3/pay_action/batch/price', 'POST')
            diagnostics.request(request)
        self.assertEqual(len(diagnostics.pending_prices), 100)
        self.assertEqual(diagnostics.snapshot()['dropped'], 1)
        request.error = Error('stream reset by client (CANCEL)')
        diagnostics.error(request)
        pending = [event for event in diagnostics.snapshot()['events'] if event['event'] == 'proxy.pending']
        self.assertEqual(len(pending), 99)
        self.assertNotIn(request.id, [event['requestId'] for event in pending])
        self.assertEqual(diagnostics.events[-1]['reason'], 'http2-stream-cancelled')

    def test_pending_renewal_snapshot_keeps_other_flows_when_one_is_unavailable(self):
        """局部采集失败不能丢弃原始请求与其他流；缺失次数不因重复快照累计。"""
        diagnostics = ConnectionDiagnostics()
        valid = flow('https://api.invalid/v3/pay_action/batch/price', 'POST')
        invalid = flow('https://api.invalid/v3/pay_action/batch/price', 'POST')
        diagnostics.request(valid)
        diagnostics.request(invalid)
        original = diagnostics.pending_price_entry
        def pending_entry(request):
            """模拟一个流在抓取快照时变得不可读。"""
            if request is invalid:
                raise RuntimeError('secret')
            return original(request)

        with patch.object(diagnostics, 'pending_price_entry', side_effect=pending_entry):
            for _ in range(2):
                saved = diagnostics.snapshot()
                self.assertEqual(saved['dropped'], 1)
                self.assertEqual(len(saved['events']), 3)
                self.assertEqual(saved['events'][-1]['requestId'], valid.id)
                self.assertNotIn('secret', json.dumps(saved))

    def test_unknown_room_error_retains_only_fixed_family_and_original_failure(self):
        """针对建房请求中止取证：协议异常和复合建连异常可区分，后缀永不进入附件。"""
        from connection_diagnostics import error_family
        messages = {
            'HTTP/2 protocol error: synthetic-secret': 'http2-protocol',
            'HTTP/2 connection closed: synthetic-secret': 'http2-closed',
            'Cannot parse HTTP response: synthetic-secret': 'http1-response',
            'Certificate verify failed: synthetic-secret': 'tls-certificate',
            'OpenSSL synthetic-secret': 'tls-openssl',
            'Multiple exceptions: synthetic-secret': 'connect-multiple-errors',
            'Connection killed: synthetic-secret': 'connect-killed',
            'synthetic-secret HTTP/2 protocol error: ': 'other',
            'unknown\nHTTP/2 protocol error: synthetic-secret': 'other',
        }
        for message, family in messages.items():
            diagnostics = ConnectionDiagnostics()
            request = flow('https://fixture.invalid/v3/pay_action/do')
            request.request.method = 'POST'
            request.error = Error(message)
            original = request.error
            diagnostics.error(request)
            event = diagnostics.events[-1]
            self.assertEqual(event['errorFamily'], family)
            self.assertEqual(event['response'], 'not-received')
            self.assertIs(request.error, original)
            self.assertEqual(request.error.msg, message)
            self.assertNotIn('synthetic-secret', json.dumps(diagnostics.snapshot()))
        self.assertEqual(error_family(None), 'none')

    def test_room_error_progress_is_read_only_and_failure_is_contained(self):
        """读取中断时区分响应头前后，诊断失败仍保留原始失败事件与错误。"""
        from account_connection_diagnostics import room_error_fields
        diagnostics = ConnectionDiagnostics()
        request = flow('https://fixture.invalid/v3/pay_action/do?token=synthetic-secret')
        original = Error('stream reset by client (CANCEL)')
        request.error = original
        request.request.timestamp_end = None
        request.server_conn.alpn = b'h2'
        for response in (None, http.Response.make(200, b'private-response')):
            request.response = response
            if response is not None:
                response.timestamp_end = None
            before = request.get_state()
            diagnostics.error(request)
            self.assertEqual(request.get_state(), before)
            event = diagnostics.events[-1]
            self.assertFalse(event['requestBodyReceived'])
            self.assertEqual(event['responseHeadersReceived'], response is not None)
            self.assertFalse(event['responseBodyReceived'])
            self.assertEqual(event['upstreamAlpn'], 'h2')
            self.assertEqual(event['reason'], 'http2-stream-cancelled')
            self.assertNotIn('private', json.dumps(event))
        request.response.timestamp_end = 3
        request.request.timestamp_end = 2
        self.assertTrue(room_error_fields(request)['responseBodyReceived'])
        self.assertTrue(room_error_fields(request)['requestBodyReceived'])
        request.request.http_version = 'private-protocol'
        request.server_conn.alpn = b'private-protocol'
        self.assertEqual(room_error_fields(request)['clientHttpVersion'], 'unknown')
        self.assertEqual(room_error_fields(request)['upstreamAlpn'], 'unknown')
        self.assertEqual(room_error_fields(None), {})
        with patch('account_connection_diagnostics.is_room_path', side_effect=RuntimeError('secret')):
            diagnostics.error(request)
        self.assertEqual(diagnostics.events[-1]['reason'], 'http2-stream-cancelled')
        self.assertIs(request.error, original)
        request.request.path = '/unrelated'
        self.assertEqual(room_error_fields(request), {})

    def test_新节点标签与浏览器一致且重复脱敏保持稳定(self):
        """验证主机和含凭据地址使用同一指纹，重复处理不改变节点及请求关联。"""
        node = 'laiwan_proxy-d5e6a40756c6'
        address = 'wss://user:password@api.fixture.invalid:9443/private-entry?access_token=secret#credential'
        for value in ('api.fixture.invalid', address, node):
            self.assertEqual(node_name(value), node)
            self.assertEqual(safe_text(safe_text(value)), node)
        self.assertEqual(safe_text(f'failed {node}'), f'failed {node}')
        diagnostics = ConnectionDiagnostics()
        request = flow('https://api.fixture.invalid/node/v1/status')
        diagnostics.record('proxy.response', request, candidates=[node], before=[node], after=[node],
                           source='laiwan_proxy', status=503, response='received')
        event = diagnostics.events[-1]
        for key in ('candidates', 'before', 'after'):
            self.assertEqual(event[key], [node])
        self.assertEqual(event['node'], node)
        self.assertEqual(event['source'], 'laiwan_proxy')
        self.assertEqual(event['requestId'], request.id)
        self.assertEqual(event['connectionId'], str(request.client_conn.id))
        self.assertEqual(event['operation'], 'proxied-request')
        self.assertEqual(event['status'], 503)
        self.assertEqual(event['response'], 'received')

    def test_共用路径登记保留操作语义且重复清理不改变实体模板(self):
        """验证共用路径登记保留操作语义且重复清理不改变实体模板。"""
        for path, segments in PATH_TEMPLATES:
            with self.subTest(path=path):
                self.assertEqual(safe_path(path), path)
                self.assertEqual(safe_path('/'.join('token=synthetic-secret' if part.startswith('{') else part
                                                   for part in segments)), path)
        for path in ('//api.fixture.invalid/private', 'https://api.fixture.invalid/private',
                     '/v10/wallet/user/extra', '/v10/wallet/../profile', '/v10/wallet/', '/', ['secret']):
            self.assertEqual(safe_path(path), '[未知接口]')

    def test_相对路径与事件名不保留任意连接资料或凭据(self):
        """验证相对路径与事件名不保留任意连接资料或凭据。"""
        diagnostics = ConnectionDiagnostics()
        inputs = ('api.fixture.invalid', '192.0.2.10:8443', '[2001:db8::10]:9443',
                  'token=synthetic-secret', 'Bearer synthetic-secret', 'synthetic-secret',
                  '%61pi.fixture.invalid', '%31%39%32.0.2.10', '%255B2001%253Adb8%253A%253A10%255D')
        for value in inputs:
            with self.subTest(value=value):
                request = flow('https://api.invalid/node/v1/status')
                diagnostics.record(f'proxy.{value}', request, path=f'/nested/{value}/operation.json', status=503)
                self.assertEqual(diagnostics.events[-1]['event'], 'application.event')
                self.assertEqual(diagnostics.events[-1]['path'], '[未知接口]')
                request.request.path = f'/nested/{value}/operation.json'
                diagnostics.request(request)
                self.assertEqual(diagnostics.events[-1]['path'], '[未知接口]')
                diagnostics.record('proxy.request', request, path=f'/v10/wallet/{value}')
                self.assertEqual(diagnostics.events[-1]['path'], '/v10/wallet/{user}')
        for path in ('/node/v1/status', '/public/v13/metadata/servers',
                     '/public/v1/hall_matching/available.json', '/public/v11/game_log/available.json',
                     '/v3/pay_action/batch/price'):
            request = flow(f'https://api.invalid{path}?token=synthetic-secret')
            diagnostics.request(request)
            self.assertEqual(diagnostics.events[-1]['path'], path)
        serialized = json.dumps(diagnostics.snapshot())
        for value in inputs:
            self.assertNotIn(value, serialized)
        self.assertTrue(any(event.get('status') == 503 for event in diagnostics.events))

    def test_原因只识别已知错误首部而不扫描地址凭据或后续诊断(self):
        """验证原因只识别已知错误首部而不扫描地址凭据或后续诊断。"""
        known = [
            ('server closed connection', 'connection-failed'),
            ('connection cancelled', 'connection-failed'),
            ('[Errno 111] Connect call failed (\'192.0.2.40\', 18080)', 'connection-failed'),
            ('[Errno 61] Connection refused', 'connection-failed'),
            ('[Errno 104] Connection reset by peer', 'connection-failed'),
            ('[Errno 110] Connection timed out', 'timeout'),
            ('timed out', 'timeout'),
        ]
        unknown = [
            'https://timeout.fixture.invalid/private?token=synthetic-secret',
            'Cookie: connection=synthetic-secret',
            'https://disconnect.fixture.invalid/private',
            'unrecognized diagnostic: connection timeout',
            'unknown\nserver closed connection',
            'server closed connection https://fixture.invalid/private',
            '[Errno 111] https://timeout.fixture.invalid/private',
            '[Errno 1111] Connect call failed',
        ]
        for message, reason in known + [(message, 'detail-withheld') for message in unknown]:
            with self.subTest(message=message):
                diagnostics = ConnectionDiagnostics()
                request = flow('https://fixture.invalid/node/v1/status')
                request.error = Error(message)
                diagnostics.error(request)
                event = diagnostics.snapshot()['events'][0]
                self.assertEqual(event['reason'], reason)
                self.assertEqual(event['operation'], 'proxied-request')
                self.assertEqual(event['method'], 'GET')
                self.assertEqual(event['source'], 'laiwan_proxy')
                self.assertEqual(event['status'], 'unavailable')
                self.assertEqual(event['response'], 'not-received')
                for value in ('fixture.invalid', '192.0.2.40', 'synthetic-secret', '/private'):
                    self.assertNotIn(value, json.dumps(diagnostics.snapshot()))

    def test_错误中的连接地址与主机不进入公开诊断(self):
        """验证错误中的连接地址与主机不进入公开诊断。"""
        diagnostics = ConnectionDiagnostics()
        request = flow('https://api.invalid/node/v1/status')
        # 固定时间与关联编号，避免随机数字恰好包含被检查的端口号。
        request.id = '11111111-1111-4111-8111-111111111111'
        request.client_conn.id = '22222222-2222-4222-8222-222222222222'
        request.server_conn.id = '33333333-3333-4333-8333-333333333333'
        with patch('connection_diagnostics.time.time', return_value=1700000000):
            diagnostics.record('proxy.error', request,
                               reason='api.invalid other.invalid:9443/private-entry 192.0.2.10:8443 [2001:db8::10]:9443 2001:db8::20')
        serialized = json.dumps(diagnostics.snapshot())
        for value in ('api.invalid', 'other.invalid', '192.0.2.10', '2001:db8::10',
                      '2001:db8::20', '9443', '8443', '/private-entry'):
            self.assertNotIn(value, serialized, '错误文本也不能复述真实连接资料')
        self.assertIn(node_name('api.invalid'), serialized, '同一节点仍须能够关联')
        self.assertEqual(node_name('api.fixture.invalid'), 'laiwan_proxy-d5e6a40756c6',
                         '与 TypeScript 共用此保留地址的节点标签')
        request = flow('https://api.invalid/public/v1/hall_matching/available.json?token=secret')
        diagnostics.request(request)
        self.assertEqual(diagnostics.events[-1]['path'], '/public/v1/hall_matching/available.json')
        self.assertNotIn('secret', json.dumps(diagnostics.snapshot()))

    def test_严格来源匹配包含协议和端口且响应编号只能来自本轮服务(self):
        """验证严格来源匹配包含协议和端口且响应编号只能来自本轮服务。"""
        server_id = '12345678-1234-4234-8234-123456789012'
        with patch.dict('os.environ', {'CLRN_RELEASE_WEB_URL': 'http://127.0.0.1:18080/',
                                      'CLRN_RELEASE_SERVER_ID': server_id}):
            diagnostics = ConnectionDiagnostics()
            for address, match in [('http://127.0.0.1:18080/asset.webp', 'matched'),
                                   ('http://127.0.0.1:18081/asset.webp', 'different'),
                                   ('https://127.0.0.1:18080/asset.webp', 'different'),
                                   ('http://other.invalid:18080/asset.webp', 'different')]:
                request = flow(address)
                diagnostics.request(request)
                self.assertEqual(diagnostics.events[-1]['originMatch'], match)
                self.assertEqual(diagnostics.events[-1]['upstreamMatch'], 'unavailable')
                self.assertFalse(diagnostics.events[-1]['fixtureHit'])
                request.server_conn.peername = ('127.0.0.1', 18080)
                request.server_conn.timestamp_tcp_setup = 1
                request.response = http.Response.make(500, b'synthetic-password',
                                                     {'X-Clrn-Release-Request': server_id + '-2'})
                diagnostics.response(request)
                event = diagnostics.events[-1]
                self.assertEqual(event['status'], 500)
                self.assertEqual(event['releaseRequestId'], server_id + '-2' if match == 'matched' else 'unverified')
                self.assertEqual(event['connectionId'], str(request.client_conn.id))
                self.assertEqual(event['upstreamConnectionId'], str(request.server_conn.id))
                request.response = None
                diagnostics.error(request)
                self.assertEqual(diagnostics.events[-1]['status'], 'unavailable')
                self.assertEqual(diagnostics.events[-1]['response'], 'not-received')
                self.assertEqual(diagnostics.events[-1]['source'],
                                 'release-static' if match == 'matched' else 'laiwan_proxy')
            output = json.dumps(diagnostics.snapshot())
            for value in ('127.0.0.1', '18080', '18081', 'other.invalid', 'synthetic-password'):
                self.assertNotIn(value, output)

    def test_错误与服务端关闭文本不记录未知凭据或任意业务正文(self):
        """验证错误与服务端关闭文本不记录未知凭据或任意业务正文。"""
        diagnostics = ConnectionDiagnostics()
        request = flow('https://error.invalid/node/v1/status')
        secret = 'Cookie: sid=synthetic-cookie X-Testing-Api-Token: synthetic-token https://error.invalid/private'
        diagnostics.record('proxy.error', request, reason=secret)
        request.websocket = WebSocketData()
        request.websocket.close_reason = secret
        diagnostics.websocket_end(request)
        output = json.dumps(diagnostics.snapshot())
        for value in ('error.invalid', 'synthetic-', '/private'):
            self.assertNotIn(value, output)
        self.assertEqual(diagnostics.events[0]['reason'], 'detail-withheld')

    def test_请求地址实际连接及模拟响应分别核验且不猜测无响应状态(self):
        """验证请求地址实际连接及模拟响应分别核验且不猜测无响应状态。"""
        server_id = '12345678-1234-4234-8234-123456789012'
        with patch.dict('os.environ', {'CLRN_RELEASE_WEB_URL': 'http://127.0.0.1:18080/',
                                      'CLRN_RELEASE_SERVER_ID': server_id}):
            diagnostics = ConnectionDiagnostics()
            for peer, connected, fixture, expected in [
                (None, None, False, 'unavailable'),
                (('127.0.0.1', 18080), None, False, 'unavailable'),
                (('192.0.2.40', 18080), 1, False, 'different'),
                (('127.0.0.1', 18081), 1, False, 'different'),
                (('127.0.0.1', 18080), 1, False, 'matched'),
                (('127.0.0.1', 18080), 1, True, 'not-applicable'),
            ]:
                with self.subTest(peer=peer, connected=connected, fixture=fixture):
                    request = flow('http://127.0.0.1:18080/asset.webp?token=synthetic-secret')
                    request.request.headers['Authorization'] = 'Bearer synthetic-secret'
                    request.server_conn.peername = peer
                    request.server_conn.timestamp_tcp_setup = connected
                    response = http.Response.make(500, b'synthetic-secret',
                                                  {'X-Clrn-Release-Request': server_id + '-1'})
                    request.response = response if fixture else None
                    diagnostics.request(request)
                    event = diagnostics.events[-1]
                    self.assertEqual(event['originMatch'], 'matched', '只证明请求地址')
                    self.assertEqual(event['path'], '[未知接口]', '来源核验仍须隐藏未登记的素材路径及查询凭据')
                    self.assertEqual(event['upstreamMatch'], expected)
                    self.assertEqual(event['fixtureHit'], fixture)
                    request.response = response
                    diagnostics.response(request)
                    event = diagnostics.events[-1]
                    self.assertEqual(event['status'], 500)
                    self.assertEqual(event['source'], 'fixture' if fixture else 'upstream')
                    self.assertEqual(event['releaseRequestId'],
                                     server_id + '-1' if expected == 'matched' else 'unverified')
                    request.response = None
                    diagnostics.error(request)
                    self.assertEqual(diagnostics.events[-1]['status'], 'unavailable')
                    self.assertEqual(diagnostics.events[-1]['response'], 'not-received')
                    self.assertEqual(diagnostics.events[-1]['upstreamMatch'], expected)
                    self.assertEqual(diagnostics.events[-1]['path'], '[未知接口]')
                    self.assertEqual(diagnostics.events[-1]['reason'], 'detail-withheld')
            output = json.dumps(diagnostics.snapshot())
            for value in ('127.0.0.1', '192.0.2.40', '18080', '18081', 'synthetic-secret'):
                self.assertNotIn(value, output)

    def test_两个认证控制入口不进入业务请求响应或错误诊断(self):
        """验证两个认证控制入口不进入业务请求响应或错误诊断。"""
        diagnostics = ConnectionDiagnostics()
        for host in ('test-mitmproxy.invalid', 'fixtures-mitmproxy.invalid'):
            request = flow(f'http://{host}/fixtures/environment', 'POST', b'{}')
            request.response = http.Response.make(200, b'{}')
            diagnostics.request(request)
            diagnostics.response(request)
            diagnostics.error(request)
        self.assertEqual(diagnostics.snapshot(), {'events': [], 'dropped': 0},
                         '控制流量不能混入真实选线和健康探测的诊断')

    def test_来源分类与主机脱敏(self):
        """验证来源分类与主机脱敏。"""
        diagnostics = ConnectionDiagnostics()
        for source in ('upstream', 'fixture'):
            request = flow('https://node-4.service.invalid/node/v1/status?token=secret')
            response = http.Response.make(503 if source == 'fixture' else 200, b'{}')
            request.response = response if source == 'fixture' else None
            diagnostics.request(request)
            request.response = response
            diagnostics.response(request)
        events = diagnostics.snapshot()['events']
        self.assertEqual([event['source'] for event in events], ['upstream', 'upstream', 'fixture', 'fixture'])
        result = json.dumps(events)
        self.assertNotIn('node-10.service.invalid', result)
        self.assertNotIn('secret', result)
        self.assertIn(node_name('node-4.service.invalid'), result)

    def test_节点资料不保存地址或其他响应字段(self):
        """验证节点资料不保存地址或其他响应字段。"""
        diagnostics = ConnectionDiagnostics()
        request = flow('https://node-0.service.invalid/public/v13/metadata/servers')
        diagnostics.request(request)
        request.metadata['diagnostic_candidates_before'] = ['node-12.service.invalid', 'node-13.service.invalid']
        request.response = http.Response.make(200, json.dumps({'token': 'secret', 'result': {
            'servers': {'node-12.service.invalid': 'private-address'}, 'token': 'secret'}}).encode())
        diagnostics.response(request)
        event = diagnostics.events[-1]
        self.assertEqual(event['before'], [node_name(value) for value in request.metadata['diagnostic_candidates_before']])
        self.assertEqual(event['after'], [node_name(next(iter(request.response.json()['result']['servers'])))])
        self.assertNotIn('secret', json.dumps(diagnostics.snapshot()))
        self.assertNotIn('private-address', json.dumps(diagnostics.snapshot()))

    def test_订阅确认与关闭仍可关联(self):
        """验证订阅确认与关闭仍可关联。"""
        diagnostics = ConnectionDiagnostics()
        request = flow('https://node-12.service.invalid/socket?access_token=secret')
        request.websocket = WebSocketData()
        for from_client, frame in [(True, {'id': 1, 'method': 0, 'params': {'token': 'secret'}}),
                                   (True, {'id': 2, 'method': 1, 'params': {'channel': 'room'}}),
                                   (False, {'id': 2, 'result': {}})]:
            request.websocket.messages.append(WebSocketMessage(1, from_client, json.dumps(frame).encode()))
            diagnostics.websocket_message(request)
        events = list(diagnostics.events)
        self.assertEqual(len(events), 2)
        self.assertEqual(events[-1]['event'], 'proxy.websocket-reply')
        self.assertEqual(events[-1]['outcome'], 'success')
        self.assertEqual(events[-1]['commandId'], 2)
        self.assertNotIn('secret', json.dumps(events))
        request.websocket.close_code = 1001
        request.websocket.close_reason = 'going away'
        diagnostics.websocket_end(request)
        self.assertEqual(diagnostics.events[-1]['code'], 1001)
        self.assertNotIn(request.id, diagnostics.pending_commands)

    def test_rpc_paths_are_correlated_without_mutating_frames(self):
        """RPC 路径关联到回复，隐藏房号、查询及认证，保持原消息不变。"""
        diagnostics = ConnectionDiagnostics()
        request = flow('https://node-12.service.invalid/socket')
        request.websocket = WebSocketData()
        frames = [(True, {'id': 7, 'method': 9, 'params': {'data': {
            'method': 'PUT', 'path': '/v10/texas_holdem/room/private-room/enter?token=secret',
            'authorization': 'secret', 'body': {'token': 'secret'}}}}),
                  (False, {'id': 7, 'error': {'code': 100, 'message': 'secret'}})]
        for from_client, frame in frames:
            message = WebSocketMessage(1, from_client, json.dumps(frame).encode())
            request.websocket.messages.append(message)
            before = message.content
            diagnostics.websocket_message(request)
            self.assertEqual(message.content, before)
        events = list(diagnostics.events)
        self.assertEqual(len(events), 3)
        for event in events[:2]:
            self.assertEqual(event['path'], '/v10/texas_holdem/room/{room}/enter')
            self.assertEqual(event['method'], 'PUT')
            self.assertEqual(event['messageType'], 'rpc')
            self.assertEqual(event['commandId'], 7)
        self.assertEqual(events[1]['source'], 'upstream')
        self.assertEqual(events[1]['outcome'], 'error')
        self.assertEqual(events[-1]['code'], 100)
        self.assertNotIn('secret', json.dumps(events))
        self.assertNotIn('private-room', json.dumps(events))

    def test_容量边界与错误脱敏(self):
        """验证容量边界与错误脱敏。"""
        diagnostics = ConnectionDiagnostics()
        request = flow('https://node-12.service.invalid/node/v1/status')
        for _ in range(5001):
            diagnostics.request(request)
        self.assertEqual(diagnostics.dropped, 1)
        self.assertEqual(len(diagnostics.events), 5000)
        self.assertEqual(safe_text('https://user:secret@node-14.service.invalid/path?token=secret'), node_name('node-14.service.invalid'))
        self.assertNotIn('secret', safe_text('failed https://node-12.service.invalid/?access_token=secret Bearer secret'))


if __name__ == '__main__':
    unittest.main()
