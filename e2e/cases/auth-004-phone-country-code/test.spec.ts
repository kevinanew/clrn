import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../helpers/diagnostic-test';
import { openHall, prepareContext, unique } from '../_shared/page';

test('AUTH-004：手机号登录选择国家区号并切换密码方式', /** 验证AUTH-004：手机号登录选择国家区号并切换密码方式。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, context }) => {
  await test.step('打开游客手机号登录表单', /** 执行打开游客手机号登录表单。 */ async () => {
    await prepareContext(context);
    await openHall(page);
    await (await unique(page, 'hall-sign-in-button')).click();
    await (await unique(page, 'sign-in-button')).click();
    await expect(await unique(page, 'country-code-selector')).toContainText(/\+\d+/);
  });
  await test.step('选择中国香港区号并确认表单回填', /** 执行选择中国香港区号并确认表单回填。 */ async () => {
    await (await unique(page, 'country-code-selector')).click();
    await expect(await unique(page, 'pick-country-code-container')).toBeVisible();
    await (await unique(page, 'country-code-list-item-852')).click();
    await expect(await unique(page, 'country-code-selector')).toContainText('中国香港');
    await expect(await unique(page, 'country-code-selector')).toContainText('+852');
    await (await unique(page, 'phone-number-input')).fill('2025550123');
    await expect(await unique(page, 'phone-number-input')).toHaveValue('2025550123');
    await expect(await unique(page, 'sms-request-code-button')).toHaveText('登录或注册');
  });
  await test.step('切换密码登录并确认密码遮蔽，不提交', /** 执行切换密码登录并确认密码遮蔽，不提交。 */ async () => {
    await (await unique(page, 'password-sign-in-button')).click();
    const password = (await unique(page, 'password-input')).locator('input');
    await expect(password).toHaveCount(1);
    await expect(password).toHaveAttribute('type', 'password');
    await password.fill('formcheck123');
    await expect(password).toHaveValue('formcheck123');
    await (await unique(page, 'phone-number-input')).fill('2025550123');
    await expect(await unique(page, 'phone-number-input')).toHaveValue('2025550123');
  });
});

test('AUTH-004：国家区号键盘空格和回车激活', /** 验证真实国家区号列表键盘激活并回填手机号表单。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, context }) => {
  await prepareContext(context);
  await openHall(page);
  await (await unique(page, 'hall-sign-in-button')).click();
  await (await unique(page, 'sign-in-button')).click();
  const selector = await unique(page, 'country-code-selector');
  await expect(selector).toContainText(/\+\d+/);
  await test.step('Tab 聚焦中国香港，空格和回车分别选择', /** 两种实际键盘操作都应关闭区号列表并回填 +852。 */ async () => {
    for (const key of ['Space', 'Enter']) {
      await selector.click();
      const list = await unique(page, 'pick-country-code-container');
      const row = await unique(page, 'country-code-list-item-852');
      await expect(list).toBeVisible();
      await tabToCountryCode(page, row);
      await page.keyboard.press(key);
      await expect(list).toBeHidden();
      await expect(selector).toContainText('+852');
    }
  });
});

/** 从当前键盘焦点开始，通过 Tab 定位国家区号选项。
 * @param page - 真实 H5 浏览器页面。
 * @param row - 待聚焦的区号选项。
 */
async function tabToCountryCode(page: Page, row: Locator): Promise<void> {
  for (let index = 0; index < 40 && !await row.evaluate(/** 判断是否已获得真实 DOM 键盘焦点。
   * @param element - 国家区号选项。 */ element => element === document.activeElement); index += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(row).toBeFocused();
}
