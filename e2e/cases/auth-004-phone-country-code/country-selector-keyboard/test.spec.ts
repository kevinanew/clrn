import { expect, test } from '../../../helpers/diagnostic-test';
import { unique } from '../../_shared/page';
import { openKeyboardCountrySelector, tabToCountryControl } from '../keyboard';

test('AUTH-004：国家地区选择器入口键盘空格和回车激活', /** 验证手机号登录的国家地区选择器入口能通过键盘打开列表。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, context }) => {
  const selector = await openKeyboardCountrySelector(page, context);
  await test.step('使用 Tab 聚焦，空格和回车分别打开列表', /** 验证真实键盘操作与按钮角色。 */ async () => {
    for (const key of ['Space', 'Enter']) {
      await tabToCountryControl(page, selector);
      await page.keyboard.press(key);
      const list = await unique(page, 'pick-country-code-container');
      await expect(list).toBeVisible();
      await (await unique(page, 'country-code-list-item-852')).click();
      await expect(selector).toHaveAttribute('role', 'button');
      await expect(selector).toContainText('+852');
    }
  });
});
