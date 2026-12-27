/** 在固定应用构建验证桌面书签位置、缩放、点击和系统快捷键。 */
import { devices, type Locator, type Page } from '@playwright/test';
import { expectBuildVersion } from '../../helpers/assertions';
import { expect, test } from '../../helpers/diagnostic-test';
import { environment } from '../../helpers/environment';
import { openHall, prepareContext, unique } from '../_shared/page';

const wide = { width: 1440, height: 900 };
const narrow = { width: 520, height: 780 };

/**
 * 检查书签卡位于应用可视区右上方。
 * @param card - 已显示的书签卡。
 * @param viewport - H5 应用外层可视区。
 */
async function expectRightOfApplication(card: Locator, viewport: Locator): Promise<void> {
  const application = await viewport.boundingBox();
  const bookmark = await card.boundingBox();
  if (!application || !bookmark) throw new Error('未找到应用或书签卡的可见布局边界');
  expect(bookmark.x).toBeGreaterThanOrEqual(application.x + application.width);
  expect(bookmark.y).toBeGreaterThanOrEqual(0);
  expect(bookmark.y).toBeLessThan(application.y + 100);
}

/**
 * 用桌面宽屏打开游客大厅并核对本次固定构建。
 * @param page - 当前用例的独立浏览器页面。
 */
async function openDesktopHall(page: Page): Promise<void> {
  await page.setViewportSize(wide);
  await prepareContext(page.context());
  await openHall(page);
  if (environment.expectedBuildSha) {
    await expectBuildVersion(page, environment.stagingUrl);
  }
  await expect(await unique(page, 'hall-auth-state-signed-out')).toBeVisible();
}

test.describe('HALL-009：桌面浏览器书签引导', /** 仅在桌面项目执行书签功能验收。 */ () => {
  test('桌面收藏卡位于应用外，收窄与关闭都能正常操作大厅', /**
   * 通过浏览器布局和点击命中验证外置入口。
   * @param fixtures - 当前浏览器页面。
   */ async ({ page }) => {
    await openDesktopHall(page);
    const card = await unique(page, 'desktop-bookmark-card');
    const viewport = page.locator('#root');
    await expect(viewport).toBeVisible();
    await expect(viewport.getByTestId('desktop-bookmark-card')).toHaveCount(0);
    const signIn = await unique(page, 'hall-sign-in-button');
    const applicationBounds = await viewport.boundingBox();
    await expect(card.getByText('收藏来玩', { exact: true })).toBeVisible();
    await expect(page.getByTestId('add-to-home-open-button')).toHaveCount(0);
    await expectRightOfApplication(card, viewport);
    await signIn.click({ trial: true });

    await page.setViewportSize(narrow);
    await expect(card).not.toBeVisible();
    await signIn.click({ trial: true });

    await page.setViewportSize(wide);
    await expect(card).toBeVisible();
    const action = card.getByTestId('desktop-bookmark-action');
    await expect(action).toHaveText('添加到书签');
    await action.click();
    const guide = card.getByTestId('desktop-bookmark-guide');
    await expect(guide).toBeVisible();
    await expect(guide).toContainText(/Ctrl\s*\+\s*D/i);
    await expect(card.getByText('收藏成功', { exact: true })).toHaveCount(0);
    await expectRightOfApplication(card, viewport);

    await card.getByTestId('desktop-bookmark-close').click();
    await expect(card).toHaveCount(0);
    expect(await viewport.boundingBox()).toEqual(applicationBounds);
    await signIn.click();
    await expect(await unique(page, 'username-or-email-sign-in-button')).toBeVisible();
  });

  test.describe('macOS 桌面标识', /** 在同一 Chromium 引擎切换桌面操作系统标识。 */ () => {
    test.use({ userAgent: devices['Desktop Safari'].userAgent });

    test('macOS 浏览器显示 Command+D 收藏提示', /**
     * 检查切换桌面操作系统标识后的实际应用提示。
     * @param fixtures - 当前浏览器页面。
     */ async ({ page }) => {
      await openDesktopHall(page);
      const card = await unique(page, 'desktop-bookmark-card');
      await card.getByTestId('desktop-bookmark-action').click();
      const guide = card.getByTestId('desktop-bookmark-guide');
      await expect(guide).toBeVisible();
      await expect(guide).toContainText(/⌘\s*\+?\s*D/);
    });
  });
});
