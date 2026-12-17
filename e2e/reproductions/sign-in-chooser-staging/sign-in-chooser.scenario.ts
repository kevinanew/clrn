import { expect, test } from '@playwright/test';
import { openHall, unique } from '../../cases/_shared/page';
import { environment } from '../../helpers/environment';

test('窄屏游客登录方式页的 Staging 提示位于忘记密码链接下方', /** 验证窄屏游客首次登录方式页的页脚布局。
 * @param fixtures - 当前用例的隔离浏览器页面。 */ async ({ page }) => {
  await openHall(page);
  const build = await page.locator('meta[name=build-version]').getAttribute('content');
  expect(build).toBeTruthy();
  if (environment.expectedBuildSha) {
    expect(build).toContain(environment.expectedBuildSha);
  }
  console.log(`H5 build: ${build}`);

  await (await unique(page, 'personal-house-join')).click();
  await expect(await unique(page, 'username-or-email-sign-in-button')).toBeVisible();
  const forgot = await unique(page, 'forget-password-button-title');
  const warning = await unique(page, 'switch-to-production-warning-text');
  await expect(forgot).toHaveText('Forgot password');
  await expect(warning).toContainText('You are using the test version (Staging).');

  await forgot.scrollIntoViewIfNeeded();
  await expect.poll(/** 计算提示顶部和链接底部之间的垂直距离。 */ async () => {
    const [linkBox, warningBox] = await Promise.all([forgot.boundingBox(), warning.boundingBox()]);
    if (!linkBox || !warningBox) throw new Error('链接或 Staging 提示缺少布局尺寸');
    return warningBox.y - (linkBox.y + linkBox.height);
  }, { message: 'Staging 提示顶边应位于忘记密码链接底边之后' }).toBeGreaterThanOrEqual(0);
});
