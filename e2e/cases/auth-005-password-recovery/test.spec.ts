import type { Locator } from '@playwright/test';
import { expectBuildVersion } from '../../helpers/assertions';
import { expect, test } from '../../helpers/diagnostic-test';
import { environment } from '../../helpers/environment';
import { openHall, openLoginForm, openNarrowSignInChooser, prepareContext, unique } from '../_shared/page';

for (const method of ['email', 'sms'] as const) {
  test(`AUTH-005：${method === 'email' ? '邮箱' : '短信'}找回密码表单可填写并返回`, /** 验证AUTH-005：$\{method === 'email' ? '邮箱' : '短信'\}找回密码表单可填写并返回。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, context }) => {
    await test.step('从用户名登录进入找回密码方式选择', /** 执行从用户名登录进入找回密码方式选择。 */ async () => {
      await prepareContext(context);
      await openHall(page);
      await openLoginForm(page);
      await (await unique(page, 'forget-password-button')).click();
      await expect(await unique(page, 'reset-password-by-email-button')).toBeVisible();
      await expect(await unique(page, 'reset-password-by-sms-button')).toBeVisible();
    });
    await test.step('填写找回密码联系方式，不发送验证码', /** 执行填写找回密码联系方式，不发送验证码。 */ async () => {
      await (await unique(page, `reset-password-by-${method}-button`)).click();
      await expect(await unique(page, 'greeting-text')).toHaveText('找回密码');
      const field = await unique(page, method === 'email' ? 'email-address-input' : 'phone-number-input');
      const value = method === 'email' ? 'e2e-form@example.invalid' : '2025550123';
      await field.fill(value);
      await expect(field).toHaveValue(value);
      await expect(await unique(page, 'next-button')).toHaveText('下一步');
    });
    await test.step('返回方式选择和用户名登录', /** 执行返回方式选择和用户名登录。 */ async () => {
      await (await unique(page, 'back-button')).click();
      await expect(await unique(page, 'reset-password-by-email-button')).toBeVisible();
      await (await unique(page, 'back-button')).click();
      await expect(await unique(page, 'username-input')).toBeVisible();
      await expect(await unique(page, 'password-input')).toHaveAttribute('type', 'password');
    });
  });
}

/**
 * 检查邮箱框是否位于表单共同的水平内边距范围。
 * @param field - 邮箱输入框。
 * @param next - 与表单对齐的下一步按钮。
 */
async function alignedWithForm(field: Locator, next: Locator): Promise<boolean> {
  const [fieldBox, nextBox] = await Promise.all([field.boundingBox(), next.boundingBox()]);
  if (!fieldBox || !nextBox) {
    throw new Error('无法取得表单元素边界');
  }
  return fieldBox.x + fieldBox.width <= nextBox.x + nextBox.width + 1;
}

test('AUTH-005：窄屏英文邮箱找回密码表单聚焦前后完整可见', /** 验证输入框和聚焦后导航在窄屏内。
 * @param root0 - 当前项目和隔离浏览器夹具。 */ async ({ page, context, isMobile }) => {
  test.skip(!isMobile, '本例验证触屏手机视口');
  await openNarrowSignInChooser(page, context);
  await (await unique(page, 'forget-password-button-title')).tap();
  await (await unique(page, 'reset-password-by-email-button')).tap();
  await expect(await unique(page, 'greeting-text')).toHaveText('Forgot password');
  const email = await unique(page, 'email-address-input');
  const back = await unique(page, 'back-button');
  const next = await unique(page, 'next-button');
  const initialBack = await back.boundingBox();
  if (!initialBack) throw new Error('无法取得返回按钮边界');
  const layoutExpect = expect.configure({ soft: true });
  await layoutExpect.poll(
    /** 等待进入表单后的输入框布局稳定。 */ () => alignedWithForm(email, next),
    { message: '邮箱输入框不应溢出表单右边界' },
  ).toBe(true);
  await email.fill('stagingtestaccountsample@example.invalid');
  await expect(email).toHaveValue('stagingtestaccountsample@example.invalid');
  await expect.poll(
    /** 输入后返回按钮仍完整显示。 */ async () => {
      const box = await back.boundingBox();
      return box?.x;
    },
    { message: '聚焦邮箱输入框后返回按钮不应移出视口' },
  ).toBeCloseTo(initialBack.x, 0);
});

for (const method of ['email', 'sms'] as const) {
  for (const key of ['Enter', 'Space'] as const) {
    test(`AUTH-005：${method} 找回密码方式键盘 ${key} 激活`, /** 验证独立游客会话中键盘可打开对应找回密码表单。
 * @param root0 - 当前隔离浏览器夹具。 */ async ({ page, context }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await prepareContext(context);
      await openHall(page);
      if (environment.expectedBuildSha) {
        await expectBuildVersion(page, environment.stagingUrl);
      }
      await (await unique(page, 'personal-house-join')).click();
      await (await unique(page, 'forget-password-button-title')).click();
      const methodButton = await unique(page, `reset-password-by-${method}-button`);
      await methodButton.focus();
      await expect(methodButton).toBeFocused();
      await page.keyboard.press(key);
      const field = method === 'email' ? 'email-address-input' : 'phone-number-input';
      await expect(page.getByTestId(field).filter({ visible: true })).toBeVisible();
      await expect(methodButton).not.toBeVisible();
      await expect(await unique(page, 'next-button')).toBeVisible();
    });
  }
}
