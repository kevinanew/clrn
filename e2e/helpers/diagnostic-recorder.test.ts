/** 验证凭据脱敏、节点汇总和截断标记，防止模拟响应被算作真实上游响应。 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnosticFields, diagnosticNode, diagnosticText } from './diagnostic-privacy';
import { DiagnosticRecorder } from './diagnostic-recorder';
import diagnosticPaths from '../mitmproxy/data/diagnostic-paths.json';

test('应用选线和订阅事件的逻辑节点、重试关联及状态在重复脱敏后保留', /** 验证应用与采集器的字段契约。 */ () => {
  const clean = {
    event: 'connection.rpc-failed', sessionId: 'session-1798761600000-test', sequence: 13,
    timestamp: 1798761600000, appState: 'active', operationId: 'operation-1', parentOperationId: 'operation-9',
    connectionId: 'connection-2',
    selectionId: 'selection-3', subscriptionId: 'subscription-4', attempt: 2, node: 'node-1',
    previousNode: 'node-unknown', selected: ['node-1', 'node-2'], errorCategory: 'rpc', rpcCode: -32000,
    decisionReason: 'active-disconnected', role: 'active', reason: 'ping timeout', transportCode: 'ETIMEDOUT', path: '/:unknown',
  };
  const fields = diagnosticFields({ ...clean, responseBody: { token: 'public-sentinel' } });
  assert.deepEqual(fields, clean);
  assert.deepEqual(diagnosticFields(fields), clean);
  const recorder = new DiagnosticRecorder();
  recorder.record(clean.event, clean);
  assert.deepEqual(recorder.snapshot().events[0], { ...clean, observedAt: recorder.events[0].observedAt });
  assert.deepEqual(diagnosticFields({ event: 'connection.room-state', path: '/v10/texas_holdem/room/:value' }),
    { event: 'connection.room-state', path: '/v10/texas_holdem/room/:value' });
  assert.deepEqual(diagnosticFields({ event: 'connection.exit-requested' }), { event: 'connection.exit-requested' });
  assert.deepEqual(diagnosticFields({ event: 'selection.joined', parentOperationId: 'operation-9' }),
    { event: 'selection.joined', parentOperationId: 'operation-9' });
});

test('关联和错误字段拒绝任意文本和超界值，仅保留安全请求模板', /** 不允许添加诊断字段后绕过脱敏。 */ () => {
  const fields = diagnosticFields({ event: 'selection.private-field', sessionId: 'session-1798761600000-SECRET',
    sequence: 0, timestamp: 'public-sentinel', operationId: 'operation-x', parentOperationId: 'operation-private',
    selectionId: 'selection-0',
    subscriptionId: 'subscription-hunter', previousNode: 'api.fixture.invalid', httpStatus: 600,
    businessCode: 'public-sentinel', rpcCode: -2.5, errorCategory: 'unregistered-error',
    transportCode: 'ERR_PRIVATE_SENTINEL', decisionReason: 'Bearer public-sentinel', role: 'custom-role',
    path: '/v11/user/:value/permission/:value/room', appState: 'private-app-state', build: 'private-build' });
  assert.deepEqual(fields, { event: 'application.event', path: '/v11/user/:value/permission/:value/room' });
});

test('连接地址与认证参数不进入诊断，节点标签与 Python 保持一致', /** 验证连接地址与认证参数不进入诊断，节点标签与 Python 保持一致。 */ () => {
  const host = 'api.fixture.invalid';
  const address = `wss://user:password@${host}:9443/private-entry?access_token=secret#credential`;
  const node = diagnosticNode(host);
  assert.equal(node, 'laiwan_proxy-d5e6a40756c6', 'Python 代理对同一保留地址也生成此标签');
  assert.match(node, /^laiwan_proxy-[a-f0-9]{12}$/);
  assert.equal(diagnosticText(address), node);
  assert.equal(diagnosticNode(address), node);
  assert.equal(diagnosticNode(node), node, '重复清理不能破坏代理节点关联');
  assert.equal(diagnosticText(`failed ${node}`), `failed ${node}`);
  assert.equal(diagnosticText(diagnosticText(address)), node);
  assert.notEqual(diagnosticNode('other.invalid'), node);
  const fields = diagnosticFields({ event: 'http.failed', node: host,
    path: '/public/v1/hall_matching/available.json?token=secret',
    reason: `failed ${address} Bearer secret access_token=other 192.0.2.10:8443 [2001:db8::10]:9443 2001:db8::20 api.fixture.invalid:9443`,
    authorization: 'secret', body: { token: 'secret' }, candidates: [host, address, node],
    before: [host], after: [address], selected: host, excluded: [host] });
  assert.equal(fields.event, 'http.failed');
  assert.equal(fields.path, '/public/v1/hall_matching/available.json');
  assert.equal(fields.node, node);
  assert.deepEqual(fields.candidates, [node, node, node]);
  assert.deepEqual(fields.before, [node]);
  assert.deepEqual(fields.after, [node]);
  assert.equal(fields.selected, node);
  assert.deepEqual(fields.excluded, [node]);
  const result = JSON.stringify(fields);
  for (const value of [host, 'secret', 'password', 'credential', 'other', '192.0.2.10',
    '2001:db8::10', '2001:db8::20', '8443', '9443', '/private-entry']) assert.ok(!result.includes(value), value);
  assert.ok(!('body' in fields));
});

test('新标签在代理历史合并后保持稳定并保留请求关联和真实状态', /** 验证新节点标签经过记录、合并及再次脱敏后仍可关联。 */ () => {
  const node = 'laiwan_proxy-d5e6a40756c6';
  const fields = { node, candidates: [node], selected: node, excluded: [node], before: [node], after: [node],
    source: 'laiwan_proxy', requestId: 'fixture-request-1', connectionId: 'fixture-connection-1',
    operation: 'proxied-request', method: 'GET', path: '/node/v1/status', status: 503, response: 'received' };
  assert.deepEqual(diagnosticFields(diagnosticFields(fields)), fields);
  const recorder = new DiagnosticRecorder();
  recorder.merge([{ event: 'proxy.response', ...fields }]);
  assert.deepEqual(diagnosticFields(recorder.snapshot().events[0]), {
    event: 'proxy.response', ...fields, observedAt: recorder.snapshot().events[0].observedAt,
  });
  assert.ok(recorder.markdown('case').includes(node));
});

test('区分候选、真实健康响应、模拟响应、缓存和 WebSocket 尝试', /** 验证区分候选、真实健康响应、模拟响应、缓存和 WebSocket 尝试。 */ () => {
  const recorder = new DiagnosticRecorder();
  recorder.record('nodes.received', { candidates: ['A', 'B', 'C'] });
  recorder.record('http.start', { node: 'A', method: 'GET', path: '/node/v1/status' });
  recorder.record('proxy.response', { node: 'A', method: 'GET', path: '/node/v1/status', source: 'upstream' });
  recorder.record('http.start', { node: 'B', method: 'GET', path: '/node/v1/status' });
  recorder.record('proxy.response', { node: 'B', method: 'GET', path: '/node/v1/status', source: 'fixture' });
  recorder.record('probe.cache', { node: 'B', source: 'application', cacheAgeMs: 2000 });
  recorder.record('websocket.start', { node: 'A' });
  const summary = recorder.markdown('case');
  assert.match(summary, new RegExp(`\\| ${diagnosticNode('A')} \\| 1 \\| 1 \\| 0 \\| 0 \\| 1 \\|`));
  assert.match(summary, new RegExp(`\\| ${diagnosticNode('B')} \\| 1 \\| 0 \\| 1 \\| 1 \\| 0 \\|`));
  assert.match(summary, new RegExp(`\\| ${diagnosticNode('C')} \\| 0 \\| 0 \\| 0 \\| 0 \\| 0 \\|`));
  assert.match(summary, /已采集应用选线与缓存决策/);
  assert.match(new DiagnosticRecorder().markdown('old build'), /无法确定/);
});

test('容量有限并显示截断，时间线按采集时间排序', /** 验证容量有限并显示截断，时间线按采集时间排序。 */ () => {
  const recorder = new DiagnosticRecorder();
  for (let index = 0; index < 5002; index++) recorder.record('probe.start', { observedAt: 9000 - index });
  const result = recorder.snapshot();
  assert.equal(result.dropped, 2);
  assert.equal(result.events.length, 5000);
  assert.ok(result.events[0].observedAt < result.events.at(-1)!.observedAt);
});


test('合并旧代理历史不会挤掉最新的浏览器失败现场', /** 验证合并旧代理历史不会挤掉最新的浏览器失败现场。 */ () => {
  const recorder = new DiagnosticRecorder();
  recorder.record('test.failure', { observedAt: 10000, reason: '连接失败' });
  recorder.merge(Array.from({ length: 5000 }, /** 为当前索引构造`{ event: 'proxy.request', observedAt: index }`。
 * @param _ - 当前操作使用的 _。
 * @param index - 当前条目在集合中的位置。 */ (_, index) => ({ event: 'proxy.request', observedAt: index })));
  assert.equal(recorder.snapshot().events.at(-1)?.event, 'test.failure');
  assert.equal(recorder.dropped, 1);
});

test('相对路径仅输出已知操作模板，记录和代理合并均不保留任意路径段', /** 验证相对路径仅输出已知操作模板，记录和代理合并均不保留任意路径段。 */ () => {
  const inputs = ['api.fixture.invalid', '192.0.2.10:8443', '[2001:db8::10]:9443',
    'token=synthetic-secret', 'Bearer synthetic-secret', 'synthetic-secret',
    '%61pi.fixture.invalid', '%31%39%32.0.2.10', '%255B2001%253Adb8%253A%253A10%255D'];
  const recorder = new DiagnosticRecorder();
  for (const input of inputs) {
    const path = `/nested/${input}/operation.json`;
    assertUnknownPath(path);
    assert.equal(diagnosticFields({ path: `/v10/wallet/${input}` }).path, '/v10/wallet/{user}');
    recorder.record('http.failed', { path, status: 503 });
    recorder.merge([{ event: 'proxy.error', path }]);
  }
  for (const path of ['/node/v1/status', '/public/v13/metadata/servers',
    '/public/v1/hall_matching/available.json', '/public/v11/game_log/available.json',
    '/v3/pay_action/batch/price']) {
    assert.equal(diagnosticFields({ path: `${path}?token=synthetic-secret#private` }).path, path);
  }
  ['//api.fixture.invalid/private', 'https://api.fixture.invalid/private',
    '/v10/wallet/user/extra', '/v10/wallet/../profile', '/v10/wallet/', '/', '[未知接口]'].forEach(assertUnknownPath);
  assert.equal(diagnosticFields({ path: ['secret'] }).path, '[未知接口]');
  const output = JSON.stringify(recorder.snapshot()) + recorder.markdown('case');
  assertNoPaths(output, inputs);
  assert.ok(recorder.snapshot().events.some(/** 判断是否存在满足以下条件的条目：`event.status === 503`。
 * @param event - 当前触发的事件。 */ event => event.status === 503), '真实失败状态仍保留');
});

test('共用路径登记保留操作语义且重复清理不改变实体模板', /** 验证共用路径登记保留操作语义且重复清理不改变实体模板。 */ () => {
  for (const path of diagnosticPaths) {
    assert.equal(diagnosticFields({ path }).path, path);
    assert.equal(diagnosticFields({ path: path.replace(/\{[^}]+\}/g, 'token=synthetic-secret') }).path, path);
  }
});

/**
 * 明确拒绝未知接口路径。
 * @param path - 非白名单路径。
 */
function assertUnknownPath(path: string): void {
  assert.equal(diagnosticFields({ path }).path, '[未知接口]');
}

/**
 * 检查每个原始路径段都未进入持久化输出。
 * @param output - 实际输出。
 * @param inputs - 原始敏感路径段。
 */
function assertNoPaths(output: string, inputs: string[]): void {
  for (const input of inputs) assert.ok(!output.includes(input), '任意路径段不能进入附件或终端摘要');
}

test('建房中止的固定错误分类经重复脱敏保留，未知自由文本不进入报告', /** 验证代理错误分类的白名单及重复清理。 */ () => {
  const recorder = new DiagnosticRecorder();
  recorder.merge([{ event: 'proxy.error', path: '/v3/pay_action/do', method: 'POST',
    errorFamily: 'http2-protocol', reason: 'detail-withheld' }]);
  const event = recorder.snapshot().events[0];
  assert.equal(event.errorFamily, 'http2-protocol');
  assert.equal(diagnosticFields(event).errorFamily, 'http2-protocol');
  assert.equal(diagnosticFields({ errorFamily: 'synthetic-secret' }).errorFamily, 'unavailable');
});


test('续时价格 pending 保留观测阶段且不传播正文或虚构状态', /** 验证代理快照合并保留实际请求字段。 */ () => {
  const recorder = new DiagnosticRecorder();
  const pending = { event: 'proxy.pending', path: '/v3/pay_action/batch/price', requestId: 'fixture-request-1',
    upstreamConnectionId: 'fixture-connection-1', requestBodyReceived: true, responseHeadersReceived: false,
    responseBodyReceived: false, phase: 'room-transport-ready', status: 'unavailable', response: 'not-received' };
  recorder.merge([{ ...pending, body: 'synthetic-secret', headers: { authorization: 'synthetic-secret' } }]);
  const { observedAt, ...event } = recorder.snapshot().events[0];
  assert.equal(typeof observedAt, 'number');
  assert.deepEqual(event, pending);
  assert.equal(diagnosticFields({ responseBodyReceived: 'synthetic-secret' }).responseBodyReceived, 'unavailable');
  assert.equal(diagnosticFields({ reason: 'http2-stream-cancelled' }).reason, 'http2-stream-cancelled');
});


test('价格预检仅保留实际观察类别，未知关联不伪造标识', /** 验证浏览器与代理各自观察的安全枚举。 */ () => {
  const recorder = new DiagnosticRecorder();
  recorder.record('http.failed', { method: 'POST', requestKind: 'browser-logical-post', preflightAssociation: 'unknown', reason: 'aborted' });
  recorder.merge([{ event: 'proxy.pending', method: 'OPTIONS', requestKind: 'proxy-options', preflightAssociation: 'unknown',
    upstreamConnectionId: 'unavailable', status: 'unavailable', response: 'not-received' }]);
  const events = recorder.snapshot().events;
  assert.equal(events[0].requestKind, 'browser-logical-post');
  assert.equal(events[1].requestKind, 'proxy-options');
  assert.equal(events[1].preflightAssociation, 'unknown');
  assert.deepEqual(diagnosticFields({ requestKind: 'private-secret', preflightAssociation: 'fake-id' }),
    { requestKind: 'unavailable', preflightAssociation: 'unavailable' });
});

test('TLS 钩子的固定失败分类及真实关联编号经过产物清理保持稳定', /** 验证 TLS 诊断白名单以及未知字段过滤。 */ () => {
  const entry = { event: 'proxy.tls-failed', phase: 'tls-failed', source: 'upstream', operation: 'upstream-tls',
    upstreamConnectionId: '11111111-1111-4111-8111-111111111111', node: diagnosticNode('api.fixture.invalid'),
    connectionId: '22222222-2222-4222-8222-222222222222', elapsedMs: 700, reason: 'tls-certificate' };
  assert.deepEqual(diagnosticFields(diagnosticFields({ ...entry, certificate: 'synthetic-secret' })), entry);
  assert.equal(diagnosticFields({ reason: 'tls-connection-closed' }).reason, 'tls-connection-closed');
  assert.equal(diagnosticFields({ reason: 'TLS failure synthetic-secret' }).reason, 'detail=withheld reason=request-failed');
});
