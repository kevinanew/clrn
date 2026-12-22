import { expect, test } from '../../../helpers/diagnostic-test';
import { unique } from '../../_shared/page';
import { openKeyboardCountrySelector, tabToCountryControl } from '../keyboard';

test('AUTH-004：国家区号键盘空格和回车激活', /** 验证真实国家区号列表键盘激活并回填手机号表单。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, context }) => {
  const selector = await openKeyboardCountrySelector(page, context);
  await test.step('Tab 聚焦中国香港，空格和回车分别选择', /** 两种实际键盘操作都应关闭区号列表并回填 +852。 */ async () => {
    for (const key of ['Space', 'Enter']) {
      await selector.click();
      const list = await unique(page, 'pick-country-code-container');
      const row = await unique(page, 'country-code-list-item-852');
      await expect(list).toBeVisible();
      await tabToCountryControl(page, row);
      await page.keyboard.press(key);
      await expect(list).toBeHidden();
      await expect(selector).toContainText('+852');
    }
  });
});
