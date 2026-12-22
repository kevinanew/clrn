/** 本机隔离重现建房已提交但响应丢失。 */
import { test, expect, type Page } from '@playwright/test';
import { mock } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { createPrivateGameRoom } from '../cases/_shared/room';

/** 模拟钱包足额，不接触真实账户。
 * @param page - 独立浏览器页面。
 */
function mockWallet(page: Page) {
  mock.method(page.request, 'put', /** 为建房前置读取提供合成余额。 */ async () => ({
    ok: /** 返回成功 HTTP 状态。 */ () => true,
    status: /** 返回成功 HTTP 状态码。 */ () => 200,
    json: /** 返回测试余额。 */ async () => ({ ok: true, result: { currencies: [{ code: 'diamond', balance: 60 }] } }),
    dispose: /** 释放合成响应，无实际网络资源。 */ async () => undefined,
  }));
}

/** 缩短隔离用例等待时间，保持真实浏览器响应判断。
 * @param page - 独立浏览器页面。
 */
function shortenResponseTimeout(page: Page) {
  const waitForResponse = page.waitForResponse.bind(page);
  mock.method(page, 'waitForResponse', /** 保留响应匹配逻辑，只缩短本机等待。
   * @param predicate - 响应匹配条件。
   * @param options - 浏览器等待选项。 */ (predicate: Parameters<Page['waitForResponse']>[0],
    options: Parameters<Page['waitForResponse']>[1]) => waitForResponse(predicate, { ...options, timeout: 1000 }));
}

test('建房响应丢失后仍保留原错误并清理本次房间', /** 通过本机 HTTP 服务确认单次提交实际完成，但响应丢失。
 * @param root0 - 独立浏览器页面。 */ async ({ page }) => {
  const server = spawn('python3', [join(__dirname, 'fixtures/orphan-room-server.py')], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const [port] = await once(server.stdout, 'data');
    const origin = 'http://127.0.0.1:' + String(port).trim();
    await page.goto(origin);
    mockWallet(page);
    shortenResponseTimeout(page);
    await expect(createPrivateGameRoom(page, /** 响应丢失时不能登记成功结果。 */ () => {
      throw new Error('不应登记成功响应');
    }, 'texas_react_native')).rejects.toThrow('operation=room-create');
    const response = await page.request.get(origin + '/state');
    expect(await response.json()).toEqual({ submissions: 1, created: false });
  } finally {
    mock.restoreAll();
    server.kill();
    await once(server, 'exit');
  }
});
