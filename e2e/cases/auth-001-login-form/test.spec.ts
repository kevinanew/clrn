/** 验证游客用户名登录表单及窄屏 Staging 提示布局。 */
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expectBuildVersion } from '../../helpers/assertions';
import { expect, test } from '../../helpers/diagnostic-test';
import { environment } from '../../helpers/environment';
import { openHall, openLoginForm, prepareContext, unique } from '../_shared/page';

test('AUTH-001：打开用户名登录表单，密码输入被遮蔽', /** 验证AUTH-001：打开用户名登录表单，密码输入被遮蔽。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, context }) => {
  await test.step('从游客大厅打开用户名登录', /** 执行从游客大厅打开用户名登录。 */ async () => {
    await prepareContext(context);
    await openHall(page);
    await openLoginForm(page);
  });
  await test.step('填写表单并检查密码遮蔽，不提交凭据', /** 执行填写表单并检查密码遮蔽，不提交凭据。 */ async () => {
    const username = await unique(page, 'username-input');
    const password = await unique(page, 'password-input');
    await username.fill('formcheck');
    await password.fill('formcheck123');
    await expect(username).toHaveValue('formcheck');
    await expect(password).toHaveValue('formcheck123');
    await expect(password).toHaveAttribute('type', 'password');
    await expect(await unique(page, 'forget-password-button')).toBeVisible();
  });
});

/**
 * 判断两个可见元素的页面边界是否相交，滚动位置不会改变结果。
 * @param notice - Staging 提示及正式版链接的容器。
 * @param field - 当前登录表单中的可见元素。
 */
async function overlaps(notice: Locator, field: Locator): Promise<boolean> {
  const [noticeBox, fieldBox] = await Promise.all([notice.boundingBox(), field.boundingBox()]);
  if (!noticeBox || !fieldBox) {
    throw new Error('Staging 提示或登录表单元素缺少布局边界');
  }
  const sharedWidth = Math.min(noticeBox.x + noticeBox.width, fieldBox.x + fieldBox.width)
    - Math.max(noticeBox.x, fieldBox.x);
  const sharedHeight = Math.min(noticeBox.y + noticeBox.height, fieldBox.y + fieldBox.height)
    - Math.max(noticeBox.y, fieldBox.y);
  return Math.min(sharedWidth, sharedHeight) > 0;
}

/**
 * 通过私人房游客入口打开 320×568 英文登录方式页。
 * @param page - 当前用例的隔离页面。
 * @param context - 当前用例的浏览器上下文。
 */
async function openNarrowSignInChooser(page: Page, context: BrowserContext) {
  await page.setViewportSize({ width: 320, height: 568 });
  await prepareContext(context);
  await context.addInitScript(
    /** 使用英语加载登录方式页和 Staging 提示。 */ () => localStorage.setItem('app.language.code.key', 'en'),
  );
  await openHall(page);
  if (environment.expectedBuildSha) {
    await expectBuildVersion(page, environment.stagingUrl);
  }
  await (await unique(page, 'personal-house-join')).tap();
  await expect(await unique(page, 'username-or-email-sign-in-button')).toBeVisible();
}

test('AUTH-001：窄屏登录方式页 Staging 提示不会盖住找回密码入口', /** 验证第一层登录方式页的英文链接与 Staging 提示不相交。
 * @param root0 - 当前浏览器项目及需要的新页面与上下文。 */ async ({ page, context, isMobile }) => {
  test.skip(!isMobile, '本例验证触屏手机视口');
  await openNarrowSignInChooser(page, context);
  const notice = await unique(page, 'switch-to-production-tip-container');
  const forgot = await unique(page, 'forget-password-button-title');
  await expect(forgot).toHaveText('Forgot password');
  await forgot.scrollIntoViewIfNeeded();
  await expect.poll(
    /** 等待登录方式页布局稳定，检查提示与找回密码链接的边界。 */ () => overlaps(notice, forgot),
    { message: 'Staging 提示不应遮挡登录方式页的找回密码入口' },
  ).toBe(false);
});

test('AUTH-001：窄屏 Staging 提示不会盖住用户名登录表单', /** 验证游客路径上的密码框、自动登录说明和找回密码入口。
 * @param root0 - 当前浏览器项目及需要的新页面与上下文。 */ async ({ page, context, isMobile }) => {
  test.skip(!isMobile, '本例验证触屏手机视口');
  await openNarrowSignInChooser(page, context);
  await (await unique(page, 'username-or-email-sign-in-button')).tap();
  const notice = await unique(page, 'switch-to-production-tip-container');
  const layoutExpect = expect.configure({ soft: true });

  for (const testId of ['password-input', 'auto-sign-in-text', 'forget-password-button']) {
    const field = await unique(page, testId);
    await layoutExpect.poll(
      /** 等待导航动画完成，确认提示区域与表单元素分开。 */ () => overlaps(notice, field),
      { message: `Staging 提示不应遮挡 ${testId}` },
    ).toBe(false);
  }
});
