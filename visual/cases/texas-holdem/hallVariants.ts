import type { Page, Request } from '@playwright/test';
import { expect, type TexasProxy } from './proxy';
import type { VisualScenario } from '../../scenarioTypes';
import { HALL_VARIANT_STATES } from './scenarios';
import { advance, click, freezeClock, selfId, visible } from './replay';
import { enableSetting, sequence, table, type Capture } from './variantSupport';

/**
 * 截取德州大厅人数、座位和进入方式的补充场景。
 * @param page - 执行操作的 Playwright 页面。
 * @param scenario - 本次执行的视觉配置或代理故障场景。
 * @param proxy - 本轮独占的代理控制对象。
 * @param room - 本轮创建并负责清理的房间信息或 ID。
 * @param capture - 将页面和场景状态保存为截图的回调。
 */
export async function captureHallVariants(page: Page, scenario: VisualScenario, proxy: TexasProxy,
  room: string, capture: Capture) {
  const self = await selfId(page);
  await freezeClock(page);
  await table(page, proxy, room, self);
  const { snapshot, done } = sequence(page, scenario, HALL_VARIANT_STATES, capture);
  await proxy.configureUI({});
  await click(page, 'auto-rebuy-button');
  await click(page, 'auto-rebuy-switch');
  await expect(visible(page, 'auto-rebuy-switch').locator('input[type="checkbox"]')).toBeChecked();
  await expect(visible(page, 'common-alert-container')).toBeHidden();
  await snapshot('auto_rebuy_enabled');
  await click(page, 'auto-rebuy-close-button');
  await click(page, 'report-pair-play-button');
  const players = page.locator('[data-testid="select-player-button"]:visible');
  await expect(players).toHaveCount(4);
  await players.nth(0).click();
  await players.nth(1).click();
  await visible(page, 'report-pair-play-reason-input').fill('Suspicious cooperation');
  await advance(page);
  await snapshot('pair_play_selected');
  await click(page, 'report-pair-play-close-button');
  await proxy.replayTexas(room, { scene: 'hall-settlement' });
  await advance(page);
  await verifySinglePrediction(page, proxy, room);
  await expect(visible(page, 'bet-next-hand-has-bet-icon')).toBeVisible();
  await expect(visible(page, 'bet-next-hand-placeholder')).toBeVisible();
  await snapshot('prediction_bet');
  await proxy.replayTexas(room, { scene: 'hall-variants-settlement_hand_prediction' });
  await advance(page);
  await expect(visible(page, 'bet-next-hand-result-amount')).toHaveText('-10');
  await snapshot('prediction_loss');
  // 让上一条结果的三秒隐藏计时器结束，避免它提前收起新的结果。
  await page.clock.runFor(3500);
  await expect(visible(page, 'bet-next-hand-result-amount')).toBeHidden();
  await proxy.replayTexas(room, { scene: 'hall-variants-settlement_hand_prediction-2' });
  await advance(page);
  await expect(visible(page, 'bet-next-hand-result-amount')).toHaveText('+20');
  await snapshot('prediction_diamond');
  await proxy.replayTexas(room, { scene: 'hall-new_game' });
  await advance(page);
  await table(page, proxy, room, self);
  await enableSetting(page, 'operation-time');
  await click(page, 'texas-holdem-delay-operation-button');
  // 操作回复收起加时按钮，再用真实恢复消息显示冷却中的按钮。
  await table(page, proxy, room, self);
  // 直接跳过五秒而不执行心跳定时器，再运行一秒更新冷却倒计时。
  await page.clock.setSystemTime((await page.evaluate(/** 在页面中读取`Date.now()`，供测试判断当前界面状态。 */ () => Date.now())) + 5000);
  await page.clock.runFor(1000);
  await expect(visible(page, 'texas-holdem-delay-operation-button')).toContainText(':');
  await snapshot('delay_cooldown');
  // 弹窗延迟显示且 zoomIn 从渲染后才开始；沿用基准截图的 1.7 秒等待完整入场。
  await visible(page, 'texas-holdem-delay-operation-button').click();
  await page.clock.runFor(1700);
  await expect(visible(page, 'common-alert-message')).toContainText(/冷却|冷卻|cool/i);
  await snapshot('delay_cooldown_alert', 0);
  done();
}

/**
 * 保持首次模拟下注响应挂起时重复点击两个金额，核对浏览器只发出一个请求。
 * @param page - 执行操作的 Playwright 页面。
 * @param proxy - 本轮独占的代理控制对象。
 * @param room - 当前回放房间 ID。
 */
async function verifySinglePrediction(page: Page, proxy: TexasProxy, room: string): Promise<void> {
  const buttons = page.locator('[data-testid="bet-next-hand-button"]:visible');
  await expect(buttons).toHaveCount(2);
  let requestCount = 0;
  /**
   * 统计当前房间的下注 PUT，忽略其他接口。
   * @param request - 浏览器发出的请求。
   */
  const countPrediction = (request: Request) => {
    if (request.method() === 'PUT' && new URL(request.url()).pathname === `/v10/texas_holdem/room/${room}/hand_prediction`) requestCount++;
  };
  page.on('request', countPrediction);
  try {
    await proxy.configureUI({ holdPredictionResponse: true });
    try {
      // 既有 prediction_bet 快照选择第二个金额，保持相同的成功展示。
      await buttons.last().click();
      await expect(visible(page, 'bet-next-hand-loading')).toBeVisible();
      await expect.poll(/** 确认模拟成功响应仍处于等待。 */ () => proxy.pendingPredictionResponses()).toBe(1);
      await buttons.last().click({ force: true });
      await buttons.first().click({ force: true });
      await expect(visible(page, 'bet-next-hand-loading')).toBeVisible();
      expect(requestCount).toBe(1);
    } finally {
      await proxy.configureUI({});
    }
    await advance(page);
    await expect(visible(page, 'bet-next-hand-has-bet-icon')).toBeVisible();
    expect(requestCount).toBe(1);
  } finally {
    page.off('request', countPrediction);
  }
}
