/** 对固定候选在真实测试牌桌中关闭已有 WebSocket，保留应用恢复链路。 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Browser, Page, TestInfo } from '@playwright/test';
import { bindScenarioProxy } from '../../../e2e/helpers/scenario-proxy';
import type { DiagnosticEvent } from '../../../e2e/helpers/diagnostic-recorder';
import type { Mitmproxy } from '../../../e2e/helpers/mitmproxy-client';
import { withMitmproxy } from '../../../e2e/helpers/mitmproxy-session';
import { installConnectionDiagnostics, recordDiagnostic } from '../../src/support/connectionDiagnostics';
import { expect, test as base } from '../../src/support/diagnosticTest';
import { buildScenarios } from '../../scenarios';
import { visualBaseUrl } from '../../target';
import { buildStorageStateForScenario, setupContextForScenario } from '../../src/support/pageSetup';
import { preparePage } from '../../src/support/preparePage';
import { texasProxyOptions } from '../texas-holdem/proxy';
import { waitForGameConnection } from '../texas-holdem/connectionReadiness';
import { waitForTableConnection } from '../../animations/tableSession';
import { createPrivateGameRoom, deletePrivateGameRoom, type RoomSession } from './room';

type Game = {
  scenario: string;
  operation: string;
  gameType: 'texas_react_native' | 'zhajinhua';
  waitForTable: (page: Page) => Promise<unknown>;
};
type Trace = () => DiagnosticEvent[];
const expectedCommit = process.env.CLRN_EXPECTED_APPLICATION_COMMIT;
const assertDiagnostics = process.env.CLRN_ASSERT_PROXY_DIAGNOSTICS === '1';

const test = base.extend<{ recoveryProxy: Mitmproxy }>({
  /**
   * 为每个真实牌桌启动单独代理，退出时清理传输和证书。
   * @param fixtures - 当前运行器的 fixture。
   * @param use - 使用本用例代理的回调。
   */
  recoveryProxy: async ({}, use) => {
    await withMitmproxy(use, { addonPath: path.resolve(__dirname, '../../../e2e/mitmproxy/game_socket_recovery.py') });
  },
});
test.skip(!assertDiagnostics, '此用例需要已包含新诊断的固定 H5 构建');

/**
 * 可选录屏停留，普通回归继续按实际事件推进。
 * @param milliseconds - 为回看证据保留的实际画面时长。
 */
async function waitForEvidence(milliseconds: number): Promise<void> {
  if (process.env.CLRN_RECORD_RECOVERY_EVIDENCE === '1') await delay(milliseconds);
}

/**
 * 等待应用从实际回调发布测试要求的事件，并保留完整关联信息。
 * @param trace - 当前连接诊断记录读取函数。
 * @param matches - 当前期望事件。
 */
async function awaitEvent(trace: Trace, matches: (event: DiagnosticEvent) => boolean): Promise<DiagnosticEvent> {
  await expect.poll(/** 仅在观测到实际应用事件后继续。 */ () => trace().some(matches), { timeout: 45000 }).toBe(true);
  const event = trace().find(matches);
  assert.ok(event, '诊断事件已退出本轮记录容量');
  return event;
}

/**
 * 核对替换连接或重建操作实际订阅、取回房间状态和恢复画面。
 * @param afterDisconnect - 故障后新增的应用事件。
 * @param initialReady - 断开前真实牌桌就绪事件。
 */
async function assertRecovery(afterDisconnect: Trace, initialReady: DiagnosticEvent): Promise<void> {
  const disconnected = await awaitEvent(afterDisconnect, /** 等待原画面连接在应用端真正断开。
   * @param event - 诊断事件。 */ event => event.event === 'connection.disconnected'
    && event.operationId === initialReady.operationId);
  const ready = await awaitEvent(afterDisconnect, /** 应用确认该游戏的画面已重新就绪。
   * @param event - 诊断事件。 */ event => event.event === 'connection.ready' && event.operation === initialReady.operation);
  expect(ready.sessionId).toBe(initialReady.sessionId);
  const resumed = afterDisconnect().filter(/** 只保留实际恢复期间同一操作的事件。
   * @param event - 诊断事件。 */ event => event.operationId === ready.operationId
    && Number(event.sequence) > Number(disconnected.sequence));
  const subscription = resumed.filter(/** 选取同一恢复操作最近确认的真实订阅。
   * @param event - 诊断事件。 */ event => event.event === 'connection.subscription-ready'
    && Number(event.sequence) < Number(ready.sequence)).at(-1);
  assert.ok(subscription, '恢复牌桌需要服务端确认新的订阅');
  expect(subscription.connectionId).not.toBe(disconnected.connectionId);
  const roomState = resumed.find(/** 先取得真实房间状态，才能宣布画面恢复。
   * @param event - 诊断事件。 */ event => event.event === 'connection.room-state' && event.outcome === 'success');
  assert.ok(roomState, '恢复画面前应记录房间状态请求成功');
  expect(Number(ready.sequence)).toBeGreaterThan(Number(roomState.sequence));
  assertRecoveryOperation(resumed, initialReady, ready, subscription);
}

/**
 * 同一操作替换连接时确认重订阅，若开始新操作则确认父关联。
 * @param resumed - 实际恢复操作的事件。
 * @param initialReady - 断开前的画面就绪事件。
 * @param ready - 恢复结束画面重新就绪事件。
 * @param subscription - 使本次恢复生效的确认订阅。
 */
function assertRecoveryOperation(resumed: DiagnosticEvent[], initialReady: DiagnosticEvent,
  ready: DiagnosticEvent, subscription: DiagnosticEvent): void {
  if (ready.operationId === initialReady.operationId) {
    expect(subscription.phase).toBe('resubscribe');
    return;
  }
  const recovery = resumed.find(/** 查找新一轮实际恢复操作的起点。
   * @param event - 诊断事件。 */ event => event.event === 'connection.prepare' && event.phase === 'recover',
  );
  assert.ok(recovery, '新操作应记录恢复起点');
  expect(recovery.parentOperationId).toBe(initialReady.operationId);
}

/**
 * 使用既有真实 Staging 私人房、游戏代理及采集器执行一次恢复。
 * @param browser - 当前测试 Chromium。
 * @param proxy - 本测试独占的恢复故障代理。
 * @param info - 当前用例和取证目录。
 * @param game - 本轮牌桌类型及就绪条件。
 */
async function runRoomRecovery(browser: Browser, proxy: Mitmproxy, info: TestInfo, game: Game): Promise<void> {
  assert.ok(expectedCommit, '请使用已校验的固定 H5 Release');
  const scenario = buildScenarios({ VISUAL_SUITE: 'all', VISUAL_LOCALES: 'en' }).find(
    /** 选择实际的桌面开局前页面。
     * @param item - 现有视觉场景。 */ item => item.pageLabel === game.scenario && item.viewport.width >= 900,
  );
  assert.ok(scenario, '缺少桌面牌桌场景');
  const context = await browser.newContext({
    ...texasProxyOptions(proxy), viewport: scenario.viewport, locale: 'en-US',
    storageState: buildStorageStateForScenario(scenario, visualBaseUrl),
    recordVideo: { dir: info.outputPath('video'), size: { width: 1280, height: 720 } },
  });
  bindScenarioProxy(context, proxy);
  const page = await context.newPage();
  const diagnostics = await installConnectionDiagnostics(context, page, info, {
    /** 读取本用例代理的独立连接观察记录。 */
    diagnostics: () => proxy.command('diagnostics'),
  });
  let room: RoomSession | undefined;
  try {
    await setupContextForScenario(context, scenario, page, { animations: 'allow' });
    recordDiagnostic(page, '开始录制真实测试牌桌流程', { operation: game.operation });
    await page.goto(new URL(scenario.path, visualBaseUrl).href);
    await preparePage(page, scenario);
    await proxy.command('recovery/arm', { gameType: game.gameType });
    const createdRoom = await createPrivateGameRoom(page, /** 读取创建响应提供的房间标识供收尾使用。
     * @param created - 本用例实际创建的房间。 */ created => { room = created; }, game.gameType);
    await game.waitForTable(page);
    const events = /** 读取应用事件，浏览器和代理事件留作辅助证据。 */ () => diagnostics.recorder.snapshot().events
      .filter(/** 只保留应用事件。
       * @param event - 采集到的事件。 */ event => event.source === 'application');
    const initial = await awaitEvent(events, /** 观察断线前的实际画面就绪。
     * @param event - 诊断事件。 */ event => event.event === 'connection.ready' && event.operation === game.operation);
    const build = String(initial.build);
    expect(build).toMatch(/^[a-f0-9]{7,40}$/);
    expect(expectedCommit.startsWith(build)).toBe(true);
    const sequence = Math.max(...events().map(/** 冻结故障前的最后应用序号。
     * @param event - 诊断事件。 */ event => Number(event.sequence)));
    await page.screenshot({ path: info.outputPath('before-disconnect.png') });
    await waitForEvidence(2500);
    recordDiagnostic(page, '测试主动关闭本房 WebSocket');
    const observed = await proxy.command<{ roomObserved: boolean; openSockets: number }>('status');
    expect(observed.roomObserved, '独立代理应已观察到真实建房成功响应').toBe(true);
    expect(observed.openSockets, '应能定位当前测试房已建立的独立游戏连接').toBeGreaterThan(0);
    const result = await proxy.command<{ closedSockets: number }>('recovery/disconnect', { roomId: createdRoom.roomId });
    expect(result.closedSockets).toBeGreaterThan(0);
    await assertRecovery(/** 使用故障后的应用事件核对恢复。
     * @returns 故障后新增记录。 */ () => events().filter(
      /** 只保留故障后的序号。
       * @param event - 诊断事件。 */ event => Number(event.sequence) > sequence,
    ), initial);
    await expect(page.locator('[data-testid="menu-button"]:visible').last()).toBeVisible();
    await page.screenshot({ path: info.outputPath('after-recovery.png') });
    await waitForEvidence(5000);
    await diagnostics.save();
  } catch (error) {
    await diagnostics.save(error);
    throw error;
  } finally {
    try {
      if (room) await deletePrivateGameRoom(room);
    } finally {
      await context.close();
    }
  }
}

test('德州真实牌桌断线后重订阅、房间状态和画面恢复', /** 验证固定候选的独立德州测试牌桌。
 * @param fixtures - 本轮浏览器及独占德州代理。
 * @param info - 当前用例身份。 */ async ({ browser, recoveryProxy }, info) => {
  await runRoomRecovery(browser, recoveryProxy, info, {
    scenario: 'signed_in_texas_pre_game', operation: 'texas-holdem',
    gameType: 'texas_react_native', waitForTable: waitForGameConnection,
  });
});

test('拼三张真实牌桌断线后重订阅、房间状态和画面恢复', /** 验证固定候选的独立拼三张测试牌桌。
 * @param fixtures - 本轮浏览器及独占拼三张代理。
 * @param info - 当前用例身份。 */ async ({ browser, recoveryProxy }, info) => {
  await runRoomRecovery(browser, recoveryProxy, info, {
    scenario: 'signed_in_zhajinhua_pre_game', operation: 'pin-san-zhang', gameType: 'zhajinhua',
    waitForTable: /** 使用已有的真实拼三张等待与有限重试行为。
     * @param page - 本次测试浏览器页面。 */ page => waitForTableConnection(page, 'zhajinhua', 'zhajinhua'),
  });
});
