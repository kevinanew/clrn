/** 验证切换底栏后，键盘焦点不会进入隐藏的大厅。 */
import { expect, test } from '../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
import { openHall, unique } from '../_shared/page';

test.skip(process.env.E2E_REPRODUCE_HIDDEN_TAB_FOCUS !== '1', '待应用修复后纳入默认回归');

test('HALL-007：游客切换到我的页面后 Tab 不会进入隐藏大厅', /** 使用真实浏览器键盘遍历焦点。
 * @param fixtures - Playwright 提供的独立浏览器页面。 */ async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHall(page);
  await expect(await unique(page, 'hall-auth-state-signed-out')).toBeVisible();
  if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
  const settingsTab = await unique(page, 'settings-tab');
  await settingsTab.click();
  await expect(settingsTab).toHaveAttribute('aria-selected', 'true');
  await expect(await unique(page, 'after-sign-in-see-asset-text')).toBeVisible();

  for (let tabCount = 0; tabCount < 40; tabCount += 1) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(/** 读取浏览器实际焦点及其隐藏祖先。 */ () => {
      const element = document.activeElement;
      return {
        testId: element?.getAttribute('data-testid'),
        hidden: Boolean(element?.closest('[aria-hidden="true"]')),
      };
    });
    expect(focus.hidden, `第 ${tabCount + 1} 次 Tab 实际聚焦 ${focus.testId}`).toBe(false);
  }
});
