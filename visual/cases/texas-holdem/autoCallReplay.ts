import type { Page, TestInfo } from '@playwright/test';
import { advanceCardSpriteClock } from '../../animations/cardSpriteClock';
import { expect, type RoomActionCounts, type TexasProxy } from './proxy';
import { restore, visible } from './replay';
import { REPLAY_PLAYER_IDS } from './replayData';

type TableReplay = { page: Page; roomId: string; self: string };
type Observation = { phase: string; expected: RoomActionCounts; observed: RoomActionCounts };
type AutoCallReplay = TableReplay & {
  proxy: TexasProxy;
  initial: RoomActionCounts;
  observations: Observation[];
};

/**
 * 通过真实 H5 操作验证同一手只需启用一次，以及余额不足时由本人决定全下。
 * @param session - 本轮真实房间和浏览器。
 * @param proxy - 拦截并在本地响应本轮牌局操作的代理。
 * @param info - 保存各阶段实际请求次数的测试报告。
 */
export async function replayAutoCall(session: TableReplay, proxy: TexasProxy, info: TestInfo): Promise<void> {
  await replayHand(session, proxy, info, /**
   * 以一次点选执行转牌跟注和河牌手动全下。
   * @param replay - 本轮独立牌局。
   */ async replay => {
    await step(replay, 'restore-autocall-select');
    const controls = await selectAutoCall(replay, '15');
    await callAfterRaises(replay, controls);
    await manualAllIn(replay, controls);
  });
}

/**
 * 验证服务端同时提供等额普通跟注和全下时须等待本人选择。
 * @param session - 本轮真实房间和浏览器。
 * @param proxy - 拦截并在本地响应本轮牌局操作的代理。
 * @param info - 保存各阶段实际请求次数的测试报告。
 */
export async function replayExactStackAutoCall(session: TableReplay, proxy: TexasProxy, info: TestInfo): Promise<void> {
  await replayHand(session, proxy, info, /**
   * 本人筹码恰好等于对手下注时验证手动全下。
   * @param replay - 本轮独立牌局。
   */ async replay => {
    await step(replay, 'restore-autocall-equal-stack-bet');
    await selectAutoCall(replay, '1500');
    await step(replay, 'restore-autocall-equal-stack-turn');
    await finishAllIn(replay, { amount: '1500', calls: 0, confirmation: 'restore-autocall-equal-stack-confirmed' });
  });
}

/**
 * 在独立牌局中执行回放，并在失败时也保存实际请求。
 * @param session - 本轮真实房间和浏览器。
 * @param proxy - 代理控制入口。
 * @param info - 测试报告。
 * @param exercise - 从同一转牌起始状态验证当前场景。
 */
async function replayHand(session: TableReplay, proxy: TexasProxy, info: TestInfo,
  exercise: (replay: AutoCallReplay) => Promise<void>): Promise<void> {
  const replay: AutoCallReplay = { ...session, proxy, initial: await proxy.roomActions(), observations: [] };
  try {
    await restore(session.page, proxy, session.roomId, session.self, 'turn', true, 'restore-autocall');
    await exercise(replay);
  } finally {
    await info.attach('texas-auto-call-rpc.json', {
      body: JSON.stringify(replay.observations, null, 2), contentType: 'application/json',
    });
  }
}

type AutoCallControls = Awaited<ReturnType<typeof selectAutoCall>>;

/**
 * 本人仍在等待对手行动时，从真实控制区启用一跟到底并核对初始可跟注金额。
 * @param replay - 本轮回放和浏览器。
 * @param initialAmount - 初次点选前应显示的跟注金额。
 */
async function selectAutoCall(replay: AutoCallReplay, initialAmount: string) {
  const { page } = replay;
  const label = page.getByText(/^(一跟到底|Any Call)$/).last();
  await expect(label).toBeVisible();
  const name = (await label.innerText()).trim();
  const preview = visible(page, `texas-holdem-auto-button-amount-${name}`);
  const indicator = visible(page, `texas-holdem-auto-button-image-on-${name}`);
  await expect(preview).toHaveText(initialAmount);
  await expect(stack(replay)).toHaveText('1500');
  await label.click();
  await advanceCardSpriteClock(page, 200);
  await expectSelected(indicator);
  return { preview, indicator };
}

/**
 * 在同一阶段连续跟进两次，确认从 15 到累计 1000 的筹码变化。
 * @param replay - 本轮回放和浏览器。
 * @param controls - 初次点选后持续使用的预选控件。
 */
async function callAfterRaises(replay: AutoCallReplay, { preview, indicator }: AutoCallControls): Promise<void> {
  await step(replay, 'restore-autocall-first-turn');
  await checkActions(replay, 'first-call', 1, 0);
  await step(replay, 'restore-autocall-first-confirmed');
  await expect(bet(replay, replay.self)).toHaveText('15');
  await expect(stack(replay)).toHaveText('1485');
  await expectSelected(indicator);

  await step(replay, 'restore-autocall-raise');
  await expect(bet(replay, REPLAY_PLAYER_IDS[1])).toHaveText('1000');
  await expect(preview).toHaveText('985');
  await step(replay, 'restore-autocall-second-turn');
  await checkActions(replay, 'second-call', 2, 0);
  await step(replay, 'restore-autocall-second-confirmed');
  await expect(bet(replay, replay.self)).toHaveText('1000');
  await expect(stack(replay)).toHaveText('500');
}

/**
 * 同一手进入河牌，余额不足时验证自动操作停止且只能手动全下。
 * @param replay - 本轮回放和浏览器。
 * @param controls - 初次点选后持续使用的预选控件。
 */
async function manualAllIn(replay: AutoCallReplay, { preview, indicator }: AutoCallControls): Promise<void> {
  const { page } = replay;
  await step(replay, 'restore-autocall-river-deal', 1900);
  const fifthCard = page.getByTestId('community_card').last().getByTestId('card-flip');
  await expect.poll(/** 推进虚拟时钟并等待实际河牌翻正。 */ async () => {
    await advanceCardSpriteClock(page, 175);
    return fifthCard.getAttribute('data-side');
  }).toBe('1');
  await step(replay, 'restore-autocall-river-bet');
  await expect(bet(replay, REPLAY_PLAYER_IDS[1])).toHaveText('600');
  await expect(preview).toHaveText('600');
  await expectSelected(indicator);

  await step(replay, 'restore-autocall-insufficient');
  await expect(visible(replay.page, 'texas-holdem-operation-button-call')).toBeHidden();
  await finishAllIn(replay, { amount: '500', calls: 2, confirmation: 'restore-autocall-manual-confirmed' });
}

/**
 * 等待预选超时，验证没有新请求。本人点击全下后验证恰好一次全下。
 * @param replay - 本轮回放和浏览器。
 * @param options - 本人剩余筹码、已完成的跟注次数及全下确认消息。
 */
async function finishAllIn(replay: AutoCallReplay,
  { amount, calls, confirmation }: { amount: string; calls: number; confirmation: string }): Promise<void> {
  await advanceCardSpriteClock(replay.page, 4200);
  await recordActions(replay, 'before-manual-all-in', calls, 0);
  const allIn = visible(replay.page, 'texas-holdem-operation-button-all_in');
  await expect(allIn).toBeVisible();
  await expect(allIn).toContainText(amount);
  await expect(stack(replay)).toHaveText(amount);
  await expect(visible(replay.page, 'texas-holdem-operation-button-fold')).toBeVisible();
  await allIn.click();
  await checkActions(replay, 'manual-all-in', calls, 1);
  await step(replay, confirmation);
  await expect(bet(replay, replay.self)).toHaveText(amount);
  await expect(stack(replay)).toHaveText('0');
  await recordActions(replay, 'final-counts', calls, 1);
}

/**
 * 推进虚拟时钟等待动作到达代理，然后断言精确次数及其余动作没有增加。
 * @param replay - 本轮回放和浏览器。
 * @param phase - 报告中使用的操作阶段。
 * @param call - 自回放开始的预期跟注次数。
 * @param allIn - 自回放开始的预期全下次数。
 */
async function checkActions(replay: AutoCallReplay, phase: string, call: number, allIn: number): Promise<void> {
  const initialCount = actionTotal(replay.initial);
  try {
    await expect.poll(/** 推进预选定时器并读取代理已拦截的操作总数。 */ async () => {
      await advanceCardSpriteClock(replay.page, 250);
      return actionTotal(await replay.proxy.roomActions()) - initialCount;
    }, { message: phase }).toBeGreaterThanOrEqual(call + allIn);
    await advanceCardSpriteClock(replay.page, 1100);
  } finally {
    await recordActions(replay, phase, call, allIn);
  }
}

/**
 * 记录实际动作并比较累计次数，同时断言没有额外动作。
 * @param replay - 本轮回放和浏览器。
 * @param phase - 报告中使用的操作阶段。
 * @param call - 自回放开始的预期跟注次数。
 * @param allIn - 自回放开始的预期全下次数。
 */
async function recordActions(replay: AutoCallReplay, phase: string, call: number, allIn: number): Promise<void> {
  const expected = { ...replay.initial, call: replay.initial.call + call, all_in: replay.initial.all_in + allIn };
  const observed = await replay.proxy.roomActions();
  replay.observations.push({ phase, expected, observed });
  expect(observed, phase).toEqual(expected);
}

/**
 * 统计代理已拦截的牌桌动作总数。
 * @param counts - 按请求名计数的本房间动作。
 */
function actionTotal(counts: RoomActionCounts): number {
  return counts.call + counts.all_in + counts.fold + counts.check + counts.raise;
}

/**
 * 推送本手的下一个事件序列，并给页面队列处理时间。
 * @param replay - 本轮回放和浏览器。
 * @param scene - Python 中登记的固定场景名称。
 * @param settle - 推进虚拟时钟的毫秒数。
 */
async function step({ page, proxy, roomId }: AutoCallReplay, scene: string, settle = 1250): Promise<void> {
  await proxy.replayTexas(roomId, { scene });
  await advanceCardSpriteClock(page, settle);
}

/**
 * 断言预选控件保持选中。未选中图标仍在 DOM，实际可见比例由变换矩阵决定。
 * @param indicator - 当前语言的一跟到底选中图标。
 */
async function expectSelected(indicator: AutoCallControls['indicator']): Promise<void> {
  await expect.poll(/** 检查选中图标的实际渲染比例。 */ () => indicator.evaluate(/**
   * 从实际样式提取横向比例。
   * @param node - 当前预选按钮上的选中图标。
   */ node => new DOMMatrix(getComputedStyle(node).transform).a)).toBe(1);
}

/**
 * 定位本人当前剩余筹码。
 * @param replay - 本轮回放和浏览器。
 */
function stack(replay: TableReplay) {
  return player(replay, replay.self).getByTestId('text-holdem-own-balance-text');
}

/**
 * 定位玩家本街累计下注。
 * @param replay - 本轮回放和浏览器。
 * @param id - 本人或夹具对手标识。
 */
function bet(replay: TableReplay, id: string) {
  return player(replay, id).getByTestId('texas-holdem-bet-amount-text').last();
}

/**
 * 在当前可见牌桌中定位指定玩家。
 * @param replay - 本轮回放和浏览器。
 * @param id - 本人或夹具对手标识。
 */
function player({ page }: TableReplay, id: string) {
  return page.locator(`[data-testid^="texas-holdem-player-container-${id}"]:visible`).last();
}
