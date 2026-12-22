/** 使用本机 HTTP 服务和真实 Chromium 验证诊断链路；无需测试账号或外网服务。 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import type { RequestListener } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type TestInfo } from '@playwright/test';
import { diagnosticNode } from './diagnostic-privacy';
import { installConnectionDiagnostics, recordDiagnostic } from '../../visual/src/support/connectionDiagnostics';

/**
 * 使用统一隔离的本机浏览器诊断服务器。
 * @param handler - 本机测试响应处理函数。
 */
function offlineServer(handler: RequestListener = defaultResponse) {
  const server = createServer(/** 为连接诊断浏览器测试提供元数据与挂起请求的本机响应。
 * @param request - 当前发出的接口请求。
 * @param response - 当前收到的接口响应。 */ (request, response) => {
    handler(request, response);
  });
  return server;
}

/**
 * 提供既有元数据、挂起请求和浏览器页面。
 * @param request - 本机请求。
 * @param response - 本机响应。
 */
const defaultResponse: RequestListener = (request, response) => {
  if (request.url === '/pending') return;
  if (request.url === '/public/v12/metadata/servers') {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ result: { servers: ['api.fixture.invalid'] }, token: 'secret' }));
    return;
  }
  response.end('<html><body>offline diagnostics</body></html>');
};

test('真实浏览器保留失败前的操作、节点列表、未完成请求和应用缓存事件', /** 验证真实浏览器保留失败前的操作、节点列表、未完成请求和应用缓存事件。 */ async () => {
  const server = offlineServer();
  await new Promise<void>(/** 等待连接诊断测试服务开始监听。
 * @param resolve - 完成当前异步等待的通知。 */ resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assertAddress(address);
  const directory = await mkdtemp(path.join(tmpdir(), 'clrn-diagnostics-test-'));
  const browser = await chromium.launch({ ...(process.env.DIAGNOSTIC_CHROME_PATH
    ? { executablePath: process.env.DIAGNOSTIC_CHROME_PATH } : {}) });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const attached: string[] = [];
    const info = { title: 'offline', project: { name: 'mobile' }, repeatEachIndex: 0, retry: 0,
      outputPath: /** 使用独立临时目录。
       * @param file - 附件文件名。
       */ (file: string) => path.join(directory, file),
      attach: /** 记录报告附件名称。
       * @param name - 附件名称。
       */ async (name: string) => { attached.push(name); } } as unknown as TestInfo;
    const diagnostics = await installConnectionDiagnostics(context, page, info);
    await page.goto(`http://127.0.0.1:${address.port}`);
    recordDiagnostic(page, '创建房间');
    await page.evaluate(/** 触发节点元数据读取和带敏感字段的诊断事件，验证采集脱敏。 */ async () => {
      await fetch('/public/v12/metadata/servers');
      window.dispatchEvent(new CustomEvent('laiwan:connection-diagnostic', { detail: {
        event: 'probe.cache', node: 'api.fixture.invalid', cacheAgeMs: 200,
        token: 'secret', body: { token: 'secret' },
      } }));
      void fetch('/pending').catch(/** 忽略本次可选操作的失败，让后续清理或就绪检查继续。 */ () => {});
    });
    await page.waitForTimeout(100);
    await diagnostics.save(new Error('应用显示重试弹窗'));
    const saved = await readFile(path.join(directory, 'connection-diagnostics.json'), 'utf8');
    for (const value of ['api.fixture.invalid', '127.0.0.1', `:${address.port}`]) {
      assert.ok(!saved.includes(value), '连接入口不能进入保存的诊断');
    }
    assert.ok(!saved.includes('secret'));
    const result = JSON.parse(saved);
    assert.ok(result.events.some(/** 判断是否存在满足以下条件的条目：`event.event === 'nodes.received'`。
 * @param event - 当前触发的事件。 */ (event: { event: string }) => event.event === 'nodes.received'));
    assert.ok(result.events.some(/** 判断是否存在满足以下条件的条目：`event.event === 'http.pending'`。
 * @param event - 当前触发的事件。 */ (event: { event: string }) => event.event === 'http.pending'));
    assert.ok(result.events.some(/** 判断是否存在满足以下条件的条目：`event.event === 'probe.cache' && event.source === 'application'`。
 * @param event - 当前触发的事件。 */ (event: { event: string; source: string }) => event.event === 'probe.cache' && event.source === 'application'));
    const node = diagnosticNode('api.fixture.invalid');
    assert.ok(result.events.some(/** 判断是否存在满足以下条件的条目：`event.event === 'nodes.received' && event.candidates.includes(node)`。
 * @param event - 当前触发的事件。 */ (event: { event: string; candidates: string[] }) =>
      event.event === 'nodes.received' && event.candidates.includes(node)));
    assert.ok(result.events.some(/** 判断是否存在满足以下条件的条目：`event.event === 'probe.cache' && event.node === node`。
 * @param event - 当前触发的事件。 */ (event: { event: string; node: string }) =>
      event.event === 'probe.cache' && event.node === node));
    const summary = await readFile(path.join(directory, 'connection-summary.md'), 'utf8');
    assert.ok(summary.includes(node));
    assert.ok(!summary.includes('api.fixture.invalid'));
    assert.deepEqual(attached, ['connection-diagnostics', 'connection-summary']);
    await context.close();
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise<void>(/** 等待本机连接诊断服务关闭，并传播关闭错误。
 * @param resolve - 完成当前异步等待的通知。
 * @param reject - 传播当前异步失败的通知。 */ (resolve, reject) => server.close(/** 按关闭结果完成或拒绝测试服务的清理等待。
 * @param error - 当前操作抛出的错误。 */ error => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * 校验本机监听结果，保留端口断言。
 * @param address - 真实服务地址。
 */
function assertAddress(address: AddressInfo | string | null): asserts address is AddressInfo {
  assert.ok(address && typeof address !== 'string');
}

/**
 * 仅在本机隔离服务中响应 CORS 预检，挂起失败场景的 OPTIONS。
 * @param methods - 服务真实收到的方法列表。
 */
function renewalServer(methods: string[]) {
  return offlineServer(/** 记录真实收到的价格请求，不为诊断制造 POST。
   * @param request - 本机请求。
   * @param response - 本机响应。 */ (request, response) => {
    const url = String(request.url);
    if (!url.startsWith('/v3/pay_action/batch/price')) {
      response.setHeader('Content-Type', 'text/html');
      response.end('<html><body>cors diagnostics</body></html>');
      return;
    }
    methods.push(String(request.method));
    if (!url.endsWith('?success=1')) return;
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Methods', 'POST');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    response.end();
  });
}

test('价格浏览器逻辑 POST 取消不能伪造线上 POST', /** 真实 Chromium 跨源预检挂起及正常请求的观察边界。 */ async () => {
  const methods: string[] = [];
  const server = renewalServer(methods);
  await new Promise<void>(/** 启动本机隔离服务。
   * @param resolve - 监听成功通知。 */ resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assertAddress(address);
  const browser = await chromium.launch({ ...(process.env.DIAGNOSTIC_CHROME_PATH
    ? { executablePath: process.env.DIAGNOSTIC_CHROME_PATH } : {}) });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const diagnostic = await installConnectionDiagnostics(context, page, {} as TestInfo);
    await page.goto(`http://127.0.0.1:${address.port}`);
    const target = `http://localhost:${address.port}/v3/pay_action/batch/price`;
    await page.evaluate(/** 发送需要 CORS 预检的 POST，在预检不返回时取消。
     * @param url - 隔离服务器价格入口。 */ async url => {
      await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(1000) })
        .catch(/** 实际失败由浏览器诊断独立采集。 */ () => {});
    }, target);
    assert.deepEqual(methods, ['OPTIONS']);
    await page.waitForTimeout(100);
    const failed = diagnostic.recorder.snapshot().events.find(/** 寻找逻辑 POST 实际失败事件。
     * @param event - 诊断记录。 */ event => event.event === 'http.failed' && event.requestKind === 'browser-logical-post');
    assert.ok(failed);
    assert.equal(failed.reason, 'aborted');
    assert.equal(failed.preflightAssociation, 'unknown');
    assert.equal(failed.status, 'unavailable');
    await page.evaluate(/** 同一隔离服务正常预检后发送 POST。
     * @param url - 隔离服务器价格入口。 */ async url => {
      await fetch(`${url}?success=1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    }, target);
    assert.deepEqual(methods, ['OPTIONS', 'OPTIONS', 'POST']);
    const completed = diagnostic.recorder.snapshot().events.find(/** 查找实际收到的价格响应。
     * @param event - 诊断记录。 */ event => event.event === 'http.response' && event.requestKind === 'browser-logical-post');
    assert.ok(completed);
    assert.equal(completed.status, 200);
    assert.equal(completed.preflightAssociation, 'unknown');
    await context.close();
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise<void>(/** 关闭隔离服务。
     * @param resolve - 关闭通知。 */ resolve => server.close(/** 关闭结束。
     */ () => resolve()));
  }
});
