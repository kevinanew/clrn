import { expect, test } from '../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
import { openHall, prepareContext, unique } from '../_shared/page';

const languages = ['es', 'ja', 'pt', 'en', 'hi', 'zh-Hans', 'zh-Hant'];

test.describe('AUTH-004：窄屏密码占位文字不遮挡显示密码图标', /** 逐语验证真实移动登录表单。 */ () => {
  test.skip(/** 仅在移动端验证 320×844 视口。
   * @param root0 - 当前浏览器项目设备配置。 */ ({ isMobile }) => !isMobile, '窄屏占位文字布局回归仅用于移动浏览器');
  for (const language of languages) {
    test(`${language} 密码占位文字与图标分离且可切换显示`, /** 使用独立游客会话验证真实布局和密码切换。
     * @param root0 - 当前页面及独立浏览器上下文。 */ async ({ context, page }) => {
      await page.setViewportSize({ width: 320, height: 844 });
      await prepareContext(context);
      await context.addInitScript(/** 初始化目标语言。
       * @param code - 目标语言代码。 */ (code) => localStorage.setItem('app.language.code.key', code), language);
      await openHall(page);
      if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
      await (await unique(page, 'personal-house-join')).tap();
      await (await unique(page, 'sign-in-button')).click();
      await (await unique(page, 'password-sign-in-button')).press('Enter');
      const input = await unique(page, 'set_password_view_input');
      const toggle = await unique(page, 'set_password_view_toggle_button');
      const eye = await unique(page, 'set_password_view_eye_image');
      await expect(input).toBeVisible();
      await expect(toggle).toBeVisible();
      await expect(eye).toBeVisible();
      await page.evaluate(/** 等待实际页面字体就绪。 */ () => document.fonts.ready);
      const eyeBounds = await eye.evaluate(/** 读取真实眼睛图标边界。
       * @param element - 眼睛图标元素。 */ (element) => element.getBoundingClientRect().toJSON());
      expect(eyeBounds.width).toBeGreaterThan(0);
      const placeholderLayout = await input.evaluate(/** 按真实输入框内容宽度计算占位文字可见右边界，允许合理裁切。
       * @param element - 密码输入元素。 */ (element) => {
        const passwordInput = element as HTMLInputElement;
        const style = getComputedStyle(element);
        const placeholderStyle = getComputedStyle(element, '::placeholder');
        const bounds = element.getBoundingClientRect();
        const canvas = document.createElement('canvas').getContext('2d');
        if (!canvas) throw new Error('无法测量占位文字');
        canvas.font = `${placeholderStyle.fontWeight} ${placeholderStyle.fontSize} ${placeholderStyle.fontFamily}`;
        const textWidth = canvas.measureText(passwordInput.placeholder).width;
        const contentLeft = bounds.left + Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.borderLeftWidth);
        const contentRight = bounds.right - Number.parseFloat(style.paddingRight) - Number.parseFloat(style.borderRightWidth);
        return { textWidth, contentWidth: contentRight - contentLeft, visibleTextRight: Math.min(contentLeft + textWidth, contentRight) };
      });
      expect(placeholderLayout.textWidth).toBeGreaterThan(0);
      expect(placeholderLayout.contentWidth).toBeGreaterThan(0);
      expect(eyeBounds.x - placeholderLayout.visibleTextRight, `${language} 占位文字不得遮挡眼睛图标`).toBeGreaterThanOrEqual(-1);
      await input.fill('formcheck7534');
      await expect(input).toHaveJSProperty('type', 'password');
      await toggle.click();
      await expect(input).toHaveJSProperty('type', 'text');
      await expect(input).toHaveValue('formcheck7534');
      await toggle.click();
      await expect(input).toHaveJSProperty('type', 'password');
      await expect(input).toHaveValue('formcheck7534');
    });
  }
});
