import { expect, test } from '../../helpers/diagnostic-test';
import { expectBuildVersion } from "../../helpers/assertions";
import { environment } from "../../helpers/environment";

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

const passwordFormLanguages = ['es', 'ja', 'en', 'hi', 'pt', 'zh-Hans', 'zh-Hant'];

test.describe('AUTH-004：窄屏电话密码登录协议不遮挡登录按钮', /** 七种语言分别使用独立的移动游客上下文。 */ () => {
  test.skip(
    /** 只在移动端验证 320×568 视口。
     * @param fixtures - 当前项目的设备配置。 */
    ({ isMobile }) => !isMobile,
    '窄屏协议布局回归仅用于移动浏览器',
  );
  for (const language of passwordFormLanguages) {
    test(`${language} 协议位于登录按钮下方`, /** 按游客真实登录路径验证两处布局边界。
     * @param fixtures - 独立页面和上下文。 */ async ({ page, context }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await prepareContext(context);
      await context.addInitScript(/** 加载本轮目标语言。
       * @param code - 应用支持的语言代码。 */ (code) => localStorage.setItem('app.language.code.key', code), language);
      await openHall(page);
      if (environment.expectedBuildSha) {
        await expectBuildVersion(page, environment.stagingUrl);
      }
      await (await unique(page, 'personal-house-join')).tap();
      await (await unique(page, 'sign-in-button')).click();
      await (await unique(page, 'password-sign-in-button')).press('Enter');
      await expect(await unique(page, 'password-input')).toBeVisible();
      await expect(await unique(page, 'sms-sign-in-button')).toBeVisible();
      const agreement = await unique(page, 'user-agreement');
      const signIn = await unique(page, 'sign-in-button');
      await expect.poll(/** 检查协议顶部与按钮底部的实际间距。 */ async () => {
        const agreementBounds = await agreement.boundingBox();
        const signInBounds = await signIn.boundingBox();
        if (!agreementBounds || !signInBounds) return Number.NEGATIVE_INFINITY;
        return agreementBounds.y - signInBounds.y - signInBounds.height;
      }, { message: `${language} 协议不得与登录按钮重叠` }).toBeGreaterThanOrEqual(-1);
      await agreement.scrollIntoViewIfNeeded();
      await expect(agreement).toBeInViewport();
      await signIn.scrollIntoViewIfNeeded();
      await expect(signIn).toBeInViewport();
    });
  }
});
