/** 由独立 Playwright 配置运行：真实浏览器和回环 HTTP 复现素材采样中的价格提示。 */
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync } from 'node:fs';
import type { TexasProxy } from '../cases/texas-holdem/proxy';
import { REPLAY_PLAYER_IDS } from '../cases/texas-holdem/replayData';
import { texasAssets } from './texasAssets';

const self = '00000000-0000-4000-8000-000000000099';
type PriceFixture = { received: Promise<string>; closed: Promise<string>; url: string; close: () => Promise<void> };

/** 等候本机服务器明确观察到的协议事件。
 * @param lines - Python 进程的独立输出行。
 * @param expected - 固定事件前缀。
 */
function waitForEvent(lines: ReturnType<typeof createInterface>, expected: string): Promise<string> {
  return new Promise(/** 登记实际事件监听。
   * @param resolve - 事件到达通知。 */ resolve => {
    /** 仅响应本轮服务固定事件。
     * @param line - 服务实际输出。 */
    const observe = (line: string) => {
      if (!line.startsWith(expected)) return;
      lines.off('line', observe);
      resolve(line);
    };
    lines.on('line', observe);
  });
}

/** 启动实际 Python 回环服务，保留实际 POST 到达和断开观测。 */
async function startPriceFixture(): Promise<PriceFixture> {
  const process = spawn('python3', [`${__dirname}/price_alert_fixture.py`], { stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: process.stdout });
  const listening = waitForEvent(lines, 'listen ');
  const received = waitForEvent(lines, 'price-received');
  const closed = waitForEvent(lines, 'price-closed');
  const close = closeFixture(process);
  try {
    const event = await Promise.race([listening, once(process, 'exit').then(/** 进程退出时明确启动失败。 */ () => { throw new Error('隔离价格服务提前退出'); }),
      delay(5000).then(/** 拒绝无限等待新服务启动。 */ () => { throw new Error('隔离价格服务启动超时'); })]);
    return { received, closed, url: `http://127.0.0.1:${event.slice('listen '.length)}`, close };
  } catch (error) { await close(); throw error; }
}

/** 生成回收本轮独立 Python 服务的资源清理函数。
 * @param process - 本轮独立服务进程。
 */
function closeFixture(process: ReturnType<typeof spawn>) {
  return /** 等待实际进程退出。 */ async function close() {
    if (process.exitCode !== null || process.signalCode !== null) return;
    const exited = once(process, 'exit');
    process.kill();
    await exited;
  };
}

/** 以真实 DOM 更新执行回放夹具，保留实际素材加载和原动画采样。
 * @param page - Chromium 页面。
 * @param action - 真实素材分类。
 * @param file - 真实素材名称。
 */
async function showAsset(page: Page, action: string, file: string) {
  const player = action === 'sticker' ? self : REPLAY_PLAYER_IDS[0];
  const category = action === 'sticker' ? 'stickers' : 'props';
  await page.getByTestId(`texas-holdem-player-container-${player}`).locator('img').evaluate(
    /** 给真实图片控件加载该素材的独立路径。
     * @param node - 本轮真实图片节点。
     * @param source - 受控本机素材路径。 */ (node, source) => { (node as HTMLImageElement).src = source; (node as HTMLImageElement).hidden = false; },
    `/frames/image/${category}/${file}.fixture.webp`);
}

/** 控制实际回放夹具，第二个道具不是目标测试阶段。
 * @param page - 本轮真实页面。
 * @param fixture - 本轮独立真实 HTTP 服务。
 * @param early - 价格错误是否在首帧前显示。
 * @param replayed - 记录本轮实际接收的回放动作。
 */
function replayProxy(page: Page, fixture: PriceFixture, early: boolean | undefined, replayed: string[]) {
  return {
    /** 向真实页面提供原素材流程要求的回放消息。
     * @param _room - 本轮隔离房间标记。
     * @param frame - 当前回放场景。 */
    async replayTexas(_room: string, frame: { scene: string; parameters: { action: string; file: string } }) {
      if (frame.scene === 'restore') return;
      const { action, file } = frame.parameters;
      replayed.push(file);
      if (file === 'tea') throw new Error('夹具观察到错误后的下一个道具回放');
      await showAsset(page, action, file);
      if (file === 'tomato' && early !== undefined) {
        await page.evaluate(/** 发起真实浏览器价格请求。 */ () => { (window as unknown as { queryPrice: () => void }).queryPrice(); });
        await fixture.received;
        if (early) {
          await page.clock.runFor(120);
          await expect(page.getByTestId('common-alert-container')).toBeVisible();
        }
      }
    },
  } as unknown as TexasProxy;
}

for (const early of [true, false]) {
  test(`真实价格错误停止素材采样 early=${early}`, /** 对照首帧前与帧间超时，保留真实错误和原清理。
   * @param root0 - 当前隔离浏览器页面。
   * @param info - 真实 Playwright 报告。 */ async ({ page }, info) => {
    const fixture = await startPriceFixture();
    const replayed: string[] = [];
    try {
      await preparePage(page, fixture);
      const proxy = replayProxy(page, fixture, early, replayed);
      let failure: unknown;
      await expect(texasAssets({ page, roomId: 'isolated-fixture', self, clip: { x: 0, y: 0, width: 450, height: 250 } }, proxy, info)
        .catch(/** 记录同一个实际硬失败供浏览器报告取证。
         * @param error - 生产采样入口抛出的实际错误。 */ error => { failure = error; throw error; }))
        .rejects.toThrow(/价格查询.*失败|Failed to query price/);
      expect(String(failure)).toMatch(/operation=table-asset-price.*reason=timeout/);
      await info.attach('实际硬失败', { body: String(failure), contentType: 'text/plain' });
      const snapshots = capturedSnapshots(info);
      expect(snapshots).toEqual(early ? [] : [0]);
      await info.attach('已写入实际快照时间', { body: JSON.stringify(snapshots), contentType: 'application/json' });
      await fixture.closed;
      await expect(page.getByTestId('common-alert-container')).toBeVisible();
      await expect(page.locator('output')).toHaveText('0');
      expect(replayed).not.toContain('tea');
    } finally {
      try {
        await info.attach('实际价格错误现场', { body: await page.screenshot(), contentType: 'image/png' });
        await info.attach('已采样动作', { body: JSON.stringify(replayed), contentType: 'application/json' });
        await attachRequestObservation(info, fixture);
      } finally {
        await fixture.close();
        await info.attach('隔离清理', { body: '实际 Python 服务进程已退出，本夹具未创建线上房间', contentType: 'text/plain' });
      }
    }
  });
}

/** 使用真实浏览器与隔离服务恢复同一个确定时钟。
 * @param page - 当前浏览器页面。
 * @param fixture - 实际本机 HTTP 服务。
 */
async function preparePage(page: Page, fixture: PriceFixture) {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.goto(fixture.url);
}

/** 只统计本轮实际写入的独立快照。
 * @param info - 当前 Playwright 报告路径。
 */
function capturedSnapshots(info: TestInfo) {
  return [0, 160, 400, 640, 960].filter(/** 检查实际存在的本轮比较图片。
   * @param time - 预定动画采样时间。 */ time => existsSync(info.snapshotPath(`en-desktop-prop-tomato-flight-${time}ms.png`)));
}

/** 在预期或异常停止时都留实际回环观测，缺失终态不可猜测。
 * @param info - 本轮报告。
 * @param fixture - 本轮真实服务。
 */
async function attachRequestObservation(info: TestInfo, fixture: PriceFixture) {
  const reached = await Promise.race([fixture.received.then(/** 实际 HTTP 请求已到达。 */ () => true),
    delay(1000).then(/** 未取得实际到达证据。 */ () => false)]);
  const termination = await Promise.race([
    fixture.closed.then(/** 服务真实观察到浏览器关闭连接。 */ () => 'server-observed-client-close'),
    delay(1000).then(/** 证据未及时到达时保留未知。 */ () => 'unavailable'),
  ]);
  await info.attach('回环请求观测', { body: JSON.stringify({ origin: fixture.url, method: 'POST', path: '/v3/pay_action/batch/price', request: reached ? 'received' : 'unavailable', response: reached ? 'not-received' : 'unavailable', termination }), contentType: 'application/json' });
}

test('隐藏价格提示时普通道具五帧采样完整', /** 验证实际正常回放不会被隐藏错误提示阻塞，原五帧照常比较。
 * @param root0 - 当前独立浏览器页面。
 * @param info - 实际报告。 */ async ({ page }, info) => {
  const fixture = await startPriceFixture();
  const replayed: string[] = [];
  try {
    await preparePage(page, fixture);
    const proxy = replayProxy(page, fixture, undefined, replayed);
    await expect(texasAssets({ page, roomId: 'isolated-fixture', self, clip: { x: 0, y: 0, width: 450, height: 250 } }, proxy, info))
      .rejects.toThrow('夹具观察到错误后的下一个道具回放');
    expect(capturedSnapshots(info)).toEqual([0, 160, 400, 640, 960]);
    await expect(page.getByTestId('common-alert-container')).toBeHidden();
    expect(replayed).toContain('tea');
  } finally { await fixture.close(); }
});
