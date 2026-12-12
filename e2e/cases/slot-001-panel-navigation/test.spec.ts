/** 验证免费抽奖面板能打开、显示状态并关闭，包括较矮的桌面视口。 */
import { test, expect } from '../_shared/read-account-fixture';
import { unique } from '../_shared/page';
import { readDiamondBalance } from '../_shared/provision';

test('SLOT-001：抽奖面板显示能量和奖品，关闭重开不消耗钻石', /** 验证SLOT-001：抽奖面板显示能量和奖品，关闭重开不消耗钻石。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, signedInAccount }) => {
  const before = await readDiamondBalance(page, signedInAccount);
  for (let visit = 0; visit < 2; visit++) {
    await test.step(`第 ${visit + 1} 次打开和关闭抽奖面板`, /** 执行第 $\{visit + 1\} 次打开和关闭抽奖面板。 */ async () => {
      await (await unique(page, 'slot-banner')).click();
      const panel = await unique(page, 'slot-machine-view');
      await expect(panel.getByTestId('energy-bar-text')).toHaveText(/^\d+\s*\/\s*\d+$/);
      for (const currency of ['coin', 'diamond', 'energy']) {
        await expect(panel.getByTestId(`prize_${currency}_text_animation_text`)).toHaveText('0');
      }
      await expect(panel.getByTestId('spin-button')).toBeVisible();
      await panel.getByTestId('close-button').click();
      await expect(panel).not.toBeVisible();
      await expect(await unique(page, 'hall-auth-state-signed-in')).toBeVisible();
    });
  }
  expect(await readDiamondBalance(page, signedInAccount)).toBe(before);
});

test.describe('老虎机桌面视口回归', /** 登记独立运行的较矮视口验证。 */ () => {
  test.skip(process.env.E2E_REPRODUCE_SLOT_TOOLBAR_CLIPPING !== '1', '应用修复部署前单独运行');

  test('SLOT-001：较矮的桌面视口保留余额工具栏和关闭按钮', /** 分别打开正常高度和较矮视口中的真实抽奖面板。
   * @param root0 - 已用只读测试账号登录的页面及会话。
   * @param testInfo - 当前 Playwright 项目信息。 */ async ({ page, signedInAccount }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '仅改变桌面视口高度');
    expect(signedInAccount.userId).toBeTruthy();
    for (const height of [800, 500]) {
      await page.setViewportSize({ width: 1280, height });
      await (await unique(page, 'slot-banner')).click();
      const panel = await unique(page, 'slot-machine-view');
      const toolbar = panel.getByTestId('top-toolbar');
      const closeButton = toolbar.getByTestId('close-button');
      await expect(panel.getByTestId('spin-button')).toBeInViewport();
      // Chromium 对缩放后的控件使用亚像素坐标，允许可见比例存在微小的舍入误差。
      const minimumVisibleRatio = 0.999;
      await expect(toolbar, `视口 1280×${height} 必须完整显示余额工具栏`).toBeInViewport({ ratio: minimumVisibleRatio });
      await expect(closeButton, `视口 1280×${height} 必须完整显示关闭按钮`).toBeInViewport({ ratio: minimumVisibleRatio });
      await closeButton.click();
      await expect(panel).not.toBeVisible();
    }
  });
});
