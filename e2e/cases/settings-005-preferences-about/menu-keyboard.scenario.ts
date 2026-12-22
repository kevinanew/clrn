import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
import { openHall, prepareContext, unique } from '../_shared/page';

const menuItems = [
  { menu: 'download-help', destination: 'download-help-list' },
  { menu: 'about-laiwan', destination: 'logo-button' },
  { menu: 'application-management', destination: 'application-management-list' },
];

/** 使用真实 Tab 按键逐项聚焦设置菜单，避免直接指定焦点。
 * @param page - 当前真实页面。
 * @param target - 当前可见的目标设置项。
 */
async function tabToMenu(page: Page, target: Locator): Promise<void> {
  for (let step = 0; step < 40; step += 1) {
    if (await target.evaluate(/** 检查浏览器当前焦点。
       * @param element - 目标设置项。 */ (element) => document.activeElement === element)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

test.describe('SETTINGS-005：游客设置菜单键盘激活', /** 按键使用独立游客会话。 */ () => {
  test.skip(/** 窄屏真实移动浏览器回归。
   * @param root0 - 当前浏览器项目配置。 */ ({ isMobile }) => !isMobile, '原缺陷测试为 320×568 移动视口');
  for (const menuItem of menuItems) {
    for (const activationKey of ['Space', 'Enter']) {
      test(`${menuItem.menu} ${activationKey} 打开目标页`, /** 真实 Tab 聚焦并检查激活行为和按钮语义。
       * @param root0 - 当前独立页面和上下文。 */ async ({ page, context }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await prepareContext(context);
        await openHall(page);
        if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
        await (await unique(page, 'settings-tab')).click();
        await expect(await unique(page, 'settings-screen')).toBeVisible();
        const menu = await unique(page, menuItem.menu);
        await tabToMenu(page, menu);
        await expect(menu).toBeFocused();
        await expect.soft(menu).toHaveAttribute('role', 'button', { timeout: 1000 });
        await expect.soft(menu).toHaveJSProperty('tabIndex', 0);
        const destination = page.getByTestId(menuItem.destination).filter({ visible: true });
        await expect(destination).toHaveCount(0);
        await page.keyboard.press(activationKey);
        await expect(destination).toBeVisible({ timeout: 5000 });
      });
    }
  }
});
