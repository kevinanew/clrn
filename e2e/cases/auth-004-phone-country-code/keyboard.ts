import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect } from '../../helpers/diagnostic-test';
import { openHall, prepareContext, unique } from '../_shared/page';

/** 打开游客手机号登录的国家地区选择器入口。
 * @param page - 真实浏览器页面。
 * @param context - 当前浏览器上下文。
 */
export async function openKeyboardCountrySelector(page: Page, context: BrowserContext): Promise<Locator> {
  await prepareContext(context);
  await openHall(page);
  await (await unique(page, 'hall-sign-in-button')).click();
  await (await unique(page, 'sign-in-button')).click();
  const selector = await unique(page, 'country-code-selector');
  await expect(selector).toContainText(/\+\d+/);
  return selector;
}

/** 使用真实 Tab 键聚焦国家地区选择控件。
 * @param page - 真实浏览器页面。
 * @param control - 待聚焦控件。
 */
export async function tabToCountryControl(page: Page, control: Locator): Promise<void> {
  for (let index = 0; index < 40 && !await control.evaluate(/** 判断真实 DOM 键盘焦点。
   * @param element - 待聚焦控件。 */ element => element === document.activeElement); index += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(control).toBeFocused();
}
