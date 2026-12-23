import { expect, type Page, type TestInfo } from '@playwright/test';
import { visible, press, pressTarget } from './appSession';
import { exerciseTablePopup as exercisePopup } from './popups';
import { captureTimeline, settleAnimations, type CaptureArea } from './timeline';
import { openRenewPopup } from './renewReadiness';
import { waitForSeatGuideStart } from './seatGuideReadiness';
import { observeLeaderboardWait } from './leaderboardDiagnostic';

/**
 * 通过所属弹层的真实遮罩关闭，避免误点其他历史面板。
 * @param page - 当前牌桌。
 * @param marker - 弹层内部标记。
 */
export async function closeTableMask(page: Page, marker: string): Promise<void> {
  await pressTarget(visible(page, marker).locator('xpath=ancestor::*[*[@data-testid="screen-mask-touch-to-close"]][1]')
    .locator(':scope > [data-testid="screen-mask-touch-to-close"]'));
}

const menuPanels = [
  { name: 'card-rank', item: 'card_rank', marker: 'card-rank-list', close: 'card-rank-popup-close' },
  { name: 'theme', item: 'theme', marker: 'game-settings-card-theme-simple', close: 'game-settings-close-button' },
  { name: 'settings', item: 'settings', marker: 'game-settings-popup-container', close: 'game-settings-close-button' },
  { name: 'buy-in', item: 'buy_in', marker: 'buy-in-close-button', close: 'buy-in-close-button' },
  { name: 'renew', item: 'renew', marker: 'renew-popup-close-button', close: 'renew-popup-close-button' },
] as const;

/**
 * 逐一覆盖共享牌桌面板，德州与拼三张分别走自己的实际入口和画面基准。
 * @param page - 当前牌桌。
 * @param info - 当前测试报告。
 * @param game - 游戏名称。
 * @param clip - 固定牌桌画幅。
 */
export async function tablePanels(page: Page, info: TestInfo, game: 'texas' | 'zhajinhua', clip: CaptureArea): Promise<void> {
  await captureSeatGuides(page, info, game, clip);
  await exercisePopup(page, info, { name: `${game}-menu`, target: page.getByTestId('drawer-menu-item-exit'), clip,
    open: /** 点击真实入口。 */ () => press(page, 'menu-button'), close: /** 通过实际按钮或遮罩关闭。 */ () => closeTableMask(page, 'drawer-menu-item-exit') });
  for (const panel of menuPanels) {
    await testStep(info, panel.name, /** 打开并采样当前牌桌面板的进出动画。 */ async () => {
      await exercisePopup(page, info, { name: `${game}-${panel.name}`, target: page.getByTestId(panel.marker), clip,
        open: /** 打开菜单后点击对应入口。 */ async () => {
          await press(page, 'menu-button');
          await settleAnimations(page, 1200, true);
          if (panel.name === 'renew') await openRenewPopup(page);
          else await press(page, `drawer-menu-item-${panel.item}`);
        }, close: /** 通过实际按钮或遮罩关闭。 */ () => press(page, panel.close) });
    });
  }
  await captureDirectPanels(page, info, game, clip);
  await expect(visible(page, 'menu-button')).toBeVisible();
}

/**
 * 在同一房间中记录子流程名称，失败保留对应的准备位置。
 * @param info - 当前报告。
 * @param name - 面板名称。
 * @param task - 面板动画流程。
 */
async function testStep(info: TestInfo, name: string, task: () => Promise<void>): Promise<void> {
  info.annotations.push({ type: 'panel', description: name });
  await task();
}

/**
 * 拼三张座位提示保留原相位和关键帧。
 * @param page - 当前牌桌。
 * @param info - 用例报告。
 * @param game - 游戏名称。
 * @param clip - 固定画幅。
 */
async function captureSeatGuides(page: Page, info: TestInfo, game: 'texas' | 'zhajinhua', clip: CaptureArea): Promise<void> {
  if (game === 'zhajinhua') {
    const arrows = page.locator('[data-testid^="seat-guide-"] img').locator('..');
    await waitForSeatGuideStart(page, arrows);
    await captureTimeline(page, info, 'zhajinhua-seat-guides', arrows,
      { clip, times: [0, 160, 500, 1000, 1500, 2000], requireMotion: true });
    // 后续面板的采样会因网络等待推进不同虚拟时长。座位动画已独立验证，
    // 其背景仅固定到真实循环起点，保留箭头、座位和面板遮挡的完整像素比较。
    await page.addStyleTag({ content: '[data-testid^="seat-guide-"] :has(> img) { transform: translateY(0px) !important; }' });
    await expect(arrows.and(page.locator('[data-testid^="seat-guide-"] :has(> img)'))).toHaveCount(9);
  }
}

/**
 * 列出游戏自己的真实面板入口。
 * @param game - 游戏名称。
 * @returns 入口和关闭标记。
 */
function directPanels(game: 'texas' | 'zhajinhua'): { name: string; open: string; marker: string; close?: string }[] {
  const prefix = game === 'texas' ? 'texas-holdem' : 'zhajinhua';
  return [
    { name: 'leaderboard', open: game === 'texas' ? `${prefix}-leaderboard-button` : 'zhajinhua-learder-borard-button', marker: 'public-leader-board-container' },
    { name: 'records', open: 'game-record-button', marker: 'review-board-description-text' },
    { name: 'chat', open: `${prefix}-chat-button`, marker: 'in-game-chat-animated-view', close: 'in-game-chat-mask' },
    { name: 'applications', open: 'buy-in-application-button', marker: 'buy-in-application-list' },
  ];
}

/**
 * 逐个打开直接面板，保留排行榜的真实请求等待。
 * @param page - 当前牌桌。
 * @param info - 用例报告。
 * @param game - 游戏名称。
 * @param clip - 固定画幅。
 */
async function captureDirectPanels(page: Page, info: TestInfo, game: 'texas' | 'zhajinhua', clip: CaptureArea): Promise<void> {
  for (const panel of directPanels(game)) {
    await exercisePopup(page, info, { name: `${game}-${panel.name}`, target: page.getByTestId(panel.marker), clip,
      open: /** 点击真实入口；排行榜完成请求后再采样动画，避免网络快慢决定“加载中”画面。 */ async () => {
        await press(page, panel.open);
        if (panel.name === 'leaderboard') {
          await observeLeaderboardWait(page, /** 原排行榜断言保持不变。 */ async () => {
            await expect.poll(/** 仅提交当前虚拟时刻的任务，等待排行榜数据或空态出现。 */ async () => {
              // 只提交当前时刻的异步任务，不推进弹窗动画的虚拟时间。
              await page.clock.runFor(0);
              return await page.getByTestId('public-leader-board-empty').isVisible()
                || await page.getByTestId('public-leader-board-item-0').isVisible();
            }, { timeout: 30_000, message: '排行榜应显示空数据或首条记录，而不是加载占位' }).toBe(true);
          });
        }
      }, close: /** 通过实际按钮或遮罩关闭。 */ () => panel.close
        ? press(page, panel.close) : closeTableMask(page, panel.marker) });
  }
}
