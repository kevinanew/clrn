import type { Locator } from '@playwright/test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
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


/**
 * 测量两个可见元素在页面中的垂直间距。
 * @param notice - Staging 提示及正式版链接。
 * @param control - 登录表单控件。
 */
async function verticalGap(notice: Locator, control: Locator): Promise<number> {
  const [noticeBox, controlBox] = await Promise.all([notice.boundingBox(), control.boundingBox()]);
  if (!noticeBox || !controlBox) throw new Error('Staging 提示或登录控件缺少布局边界');
  return noticeBox.y - (controlBox.y + controlBox.height);
}

test('AUTH-004：窄屏电话号码登录表单 Staging 提示不遮挡控件', /** 验证 320×568 游客私人房登录入口。
 * @param root0 - 当前浏览器项目及需要的新页面与上下文。 */ async ({ page, context, isMobile }) => {
  test.skip(!isMobile, '本例验证触屏手机视口');
  await page.setViewportSize({ width: 320, height: 568 });
  await prepareContext(context);
  await openHall(page);
  if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
  await (await unique(page, 'personal-house-join')).tap();
  await (await unique(page, 'sign-in-button')).tap();
  const notice = await unique(page, 'switch-to-production-tip-container');
  const layoutExpect = expect.configure({ soft: true });
  for (const testId of ['sms-request-code-button', 'password-sign-in-button']) {
    const control = await unique(page, testId);
    await layoutExpect.poll(
      /** 等待导航动画结束，检查 Staging 提示位于登录控件下方。 */ () => verticalGap(notice, control),
      { message: `Staging 提示应位于 ${testId} 下方` },
    ).toBeGreaterThanOrEqual(0);
  }
  await notice.scrollIntoViewIfNeeded();
  await expect(notice).toBeVisible();
});
