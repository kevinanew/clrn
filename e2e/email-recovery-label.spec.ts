/** 验证游客邮箱找回密码页面的多语言标签布局。 */
import { devices, type Locator } from '@playwright/test';
import { expect, test } from './helpers/diagnostic-test';
import { openHall, prepareContext, unique } from './cases/_shared/page';
import { expectBuildVersion } from './helpers/assertions';
import { environment } from './helpers/environment';

test.use({ ...devices['iPhone 13'], defaultBrowserType: 'chromium', baseURL: environment.stagingUrl });

const languages = [
  { code: 'en', label: 'Email' },
  { code: 'es', label: 'Correo electrónico' },
  { code: 'pt', label: 'Caixa de correio eletrónico' },
  { code: 'ja', label: 'メールボックス' },
  { code: 'hi', label: 'ईमेल' },
  { code: 'zh-Hans', label: '邮箱' },
  { code: 'zh-Hant', label: '郵箱' },
];

/**
 * 检查输入框占位符的完整可见宽度。
 * @param input - 邮箱输入框。
 */
async function expectPlaceholderFits(input: Locator): Promise<void> {
  const metrics = await input.evaluate(/** 测量输入框实际字体和可用宽度。
   * @param element - 邮箱输入框。 */ element => {
    const field = element as HTMLInputElement;
    const style = getComputedStyle(field);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    context.font = `${style.fontSize} ${style.fontFamily}`;
    return {
      value: field.placeholder,
      textWidth: context.measureText(field.placeholder).width,
      available: field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    };
  });
  console.log('邮箱占位符', metrics);
  expect(metrics.value).not.toBe('');
  expect(metrics.value).not.toBe('please_enter_your_email_address');
  expect(metrics.textWidth).toBeLessThanOrEqual(metrics.available + 1);
}

for (const language of languages) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
    test(`邮箱找回密码字段完整可见：${language.code} ${viewport.width}px`, /** 在隔离游客会话中读取实际翻译和布局。
     * @param root0 - 当前浏览器页面和上下文。 */ async ({ page, context }) => {
      await page.setViewportSize(viewport);
      await prepareContext(context);
      await context.addInitScript(/** 设置当前测试语言。
       * @param code - 应用语言代码。 */ code => localStorage.setItem('app.language.code.key', code), language.code);
      await openHall(page);
      if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
      await (await unique(page, 'daily-bonus-button')).tap();
      await (await unique(page, 'forget-password-button-title')).tap();
      await (await unique(page, 'reset-password-by-email-button')).tap();
      const label = page.getByText(language.label, { exact: true }).filter({ visible: true });
      await expect(label).toHaveCount(1);
      const input = await unique(page, 'email-address-input');
      await expect(input).toBeVisible();
      await page.evaluate(/** 等待字体加载完成。 */ async () => { await document.fonts.ready; });
      const metrics = await label.evaluate(/** 读取显示标签的布局和实际内容宽度。
       * @param element - 邮箱字段标签。 */ element => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
      }));
      console.log(language.code, viewport.width, language.label, metrics);
      await expectPlaceholderFits(input);
      expect.soft(metrics.scrollWidth, '邮箱标签横向完整可见').toBeLessThanOrEqual(metrics.clientWidth + 1);
      expect.soft(metrics.scrollHeight, '邮箱标签纵向完整可见').toBeLessThanOrEqual(metrics.clientHeight + 1);
    });
  }
}
