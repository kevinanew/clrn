import { expect, test } from '../_shared/read-account-fixture';
import { environment } from '../../helpers/environment';
import { formInput } from '../_shared/form';
import { goBack } from '../_shared/navigation';
import { unique } from '../_shared/page';
import { openSettings } from '../_shared/settings-navigation';

test('SETTINGS-007：修改密码的八至十六位边界', /** 验证SETTINGS-007：修改密码的八至十六位边界。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, signedInAccount }) => {
  expect(signedInAccount.userId).toBeTruthy();
  await openSettings(page, 'account-security');
  await (await unique(page, 'account-security-item-2')).click();
  const oldPassword = await formInput(page, 'old-password-input');
  const newPassword = await formInput(page, 'new-password-input');
  const confirm = await unique(page, 'confirm-button');
  await expect(confirm).toHaveAttribute('aria-disabled', 'true');
  await test.step('旧密码有效时验证新密码的七、八、十六、十七位', /** 执行旧密码有效时验证新密码的七、八、十六、十七位。 */ async () => {
    await oldPassword.fill('12345678');
    for (const [value, disabled] of [
      ['1234567', true], ['12345678', false],
      ['12345678901234567', true], ['1234567890123456', false],
    ] as const) {
      await newPassword.fill(value);
      if (disabled) await expect(confirm).toHaveAttribute('aria-disabled', 'true');
      else await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    }
  });
  await test.step('新密码有效时验证旧密码边界和清空状态', /** 执行新密码有效时验证旧密码边界和清空状态。 */ async () => {
    for (const [value, disabled] of [
      ['1234567', true], ['1234567890123456', false],
      ['12345678901234567', true], ['', true],
    ] as const) {
      await oldPassword.fill(value);
      if (disabled) await expect(confirm).toHaveAttribute('aria-disabled', 'true');
      else await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    }
  });
  await test.step('返回账号安全，不提交修改密码请求', /** 执行返回账号安全，不提交修改密码请求。 */ async () => {
    await goBack(page);
    await expect(await unique(page, 'account-security-items-list')).toBeVisible();
  });
});

test('SETTINGS-007：确认按钮支持空格和回车', /** 验证修改密码按钮的键盘激活与错误反馈，不变更测试账号密码。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, signedInAccount }) => {
  expect(signedInAccount.userId).toBeTruthy();
  await openSettings(page, 'account-security');
  await (await unique(page, 'account-security-item-2')).click();
  const confirm = await unique(page, 'confirm-button');
  const oldPassword = await formInput(page, 'old-password-input');
  const newPassword = await formInput(page, 'new-password-input');
  await expect(confirm).toHaveAttribute('aria-disabled', 'true');
  await expect(confirm).toHaveAttribute('role', 'button');
  const invalidPassword = environment.testPassword === 'Invalid7513' ? 'Incorrect7513' : 'Invalid7513';
  await oldPassword.fill(invalidPassword);
  await newPassword.fill('NeverUsed7513');
  let requestCount = 0;
  page.on('request', /** 统计本次键盘操作发送的改密请求，不读取密码字段。
   * @param request - 浏览器发出的请求。 */ request => {
    if (request.method() === 'PUT' && new URL(request.url()).pathname === '/v10/user/account/password/change') requestCount += 1;
  });
  await test.step('空格、回车各自发出一次真实请求并提示密码错误', /** 只提交故意错误的旧密码，不变更账号。 */ async () => {
    for (const [index, key] of ['Space', 'Enter'].entries()) {
      await newPassword.focus();
      await page.keyboard.press('Tab');
      await expect(confirm).toBeFocused();
      const responsePromise = page.waitForResponse(/** 仅匹配本次测试的改密请求响应。
       * @param response - 当前接口响应。 */ response =>
        response.request().method() === 'PUT' && new URL(response.url()).pathname === '/v10/user/account/password/change');
      await page.keyboard.press(key);
      const response = await responsePromise;
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ ok: false });
      await expect(page.getByText('密码错误', { exact: true }).filter({ visible: true })).toBeVisible();
      const okay = page.getByText('好的', { exact: true }).filter({ visible: true });
      await okay.click();
      await expect(okay).toBeHidden();
      expect(requestCount).toBe(index + 1);
    }
  });
});
