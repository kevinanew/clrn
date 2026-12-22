import { expect, test } from '../../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../../helpers/assertions';
import { environment } from '../../../helpers/environment';
import { openHall, prepareContext, unique } from '../../_shared/page';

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
