import type { Page } from '@playwright/test';
import { expect, type RoomActionCounts, type TexasProxy } from './proxy';
import { advance, click } from './replay';
import { autoButtons, table } from './variantSupport';

const directions = [
  { first: 'all-in-call', next: 'standard', amounts: [[15, 15], [20, 1000]],
    finalScene: 'texas-auto-call-by-current-bet', expected: { call: 1, all_in: 0 } },
  { first: 'standard', next: 'all-in-call', amounts: [[20, 1000], [15, 15]],
    finalScene: 'texas-auto-call-by-current-stack', expected: { call: 0, all_in: 1 } },
] as const;

type Direction = typeof directions[number];
type TableReplay = { page: Page; roomId: string; self: string };

/**
 * 读取由本轮代理拦截并本地响应的德州操作次数。
 * @param proxy - 本轮牌桌的独占代理。
 */
async function counts(proxy: TexasProxy): Promise<RoomActionCounts> {
  return (await proxy.status()).roomActionCounts;
}

/**
 * 通过实际牌桌界面在两手牌间保留历史操作金额，记录本手预选跟注触发的动作。
 * @param session - 本轮牌桌、房间和玩家。
 * @param proxy - 只隔离本轮牌局的代理。
 * @param direction - 本轮比较的历史及当前跟注和全下金额。
 */
async function runDirection(session: TableReplay, proxy: TexasProxy, direction: Direction) {
  const { page, roomId, self } = session;
  await table(page, proxy, roomId, self, direction.first);
  const beforeFold = await counts(proxy);
  await click(page, 'texas-holdem-operation-button-fold');
  await expect.poll(/** 确认前一手弃牌操作已由本轮代理拦截。 */ async () => (await counts(proxy)).fold)
    .toBe(beforeFold.fold + 1);

  await proxy.replayTexas(roomId, { scene: 'hall-new_game' });
  await advance(page);
  await table(page, proxy, roomId, self, direction.next, true);
  await autoButtons(page, proxy, roomId);
  const selectedAt = Date.now();
  await page.getByText(/一跟到底|Any Call/).last().click();
  await advance(page);
  const before = await counts(proxy);
  await proxy.replayTexas(roomId, { scene: direction.finalScene });
  await expect.poll(/** 推进预选操作的定时器，等待代理看到跟注或全下。 */ async () => {
    await page.clock.runFor(250);
    const observed = await counts(proxy);
    return observed.call + observed.all_in - before.call - before.all_in;
  }, { message: '德州预选操作定时器到期后应尝试跟注或全下' }).toBeGreaterThan(0);
  await advance(page);
  const after = await counts(proxy);
  return { selectedAt, observedAt: Date.now(), amounts: direction.amounts, expected: direction.expected,
    observed: { call: after.call - before.call, all_in: after.all_in - before.all_in } };
}

/**
 * 对照普通跟注和需要全下的两种金额方向，保留两条回放的实际结果。
 * @param session - 已就绪的本轮德州牌桌。
 * @param proxy - 本轮牌桌的独占代理。
 */
export async function replayAutoCall(session: TableReplay, proxy: TexasProxy) {
  const results = [];
  for (const direction of directions) {
    results.push(await runDirection(session, proxy, direction));
  }
  return results;
}
