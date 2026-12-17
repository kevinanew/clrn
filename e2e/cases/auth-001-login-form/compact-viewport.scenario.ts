/** 验证窄屏 H5 登录表单和 Staging 提示区域各自占用独立空间。 */
import { expect, type Locator, test } from '@playwright/test';
import { openHall, unique } from '../_shared/page';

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

test('窄屏 H5 的 Staging 提示不会盖住用户名登录表单', /** 验证游客路径上的密码框、自动登录说明和找回密码入口。
 * @param root0 - 提供用于访问 H5 的新页面。 */ async ({ page }) => {
  await page.context().addInitScript(
    /** 使用英语加载登录表单及 Staging 提示。 */ () => localStorage.setItem('app.language.code.key', 'en'),
  );
  await openHall(page);
  await page.getByText('Join Private Room', { exact: true }).tap();
  await (await unique(page, 'username-or-email-sign-in-button')).tap();
  const notice = await unique(page, 'switch-to-production-tip-container');

  for (const testId of ['password-input', 'auto-sign-in-text', 'forget-password-button']) {
    const field = await unique(page, testId);
    await expect.soft.poll(
      /** 等待导航动画完成，确认提示区域与表单元素分开。 */ () => overlaps(notice, field),
      { message: `Staging 提示不应遮挡 ${testId}` },
    ).toBe(false);
  }
});
