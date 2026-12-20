/** 验证游客邮箱找回密码页面的多语言标签布局。 */
import { expect, test } from '@playwright/test';
import { openHall, prepareContext, unique } from '../../cases/_shared/page';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';

const languages = [
  { code: 'en', label: 'Email' },
  { code: 'es', label: 'Correo electrónico' },
  { code: 'pt', label: 'Caixa de correio eletrónico' },
  { code: 'ja', label: 'メールボックス' },
  { code: 'hi', label: 'ईमेल' },
  { code: 'zh-Hans', label: '邮箱' },
  { code: 'zh-Hant', label: '郵箱' },
];

for (const language of languages) {
  test(`邮箱找回密码字段完整可见：${language.code}`, /** 在隔离游客会话中读取实际翻译和布局。
   * @param root0 - 当前浏览器页面和上下文。 */ async ({ page, context }) => {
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
    await expect(await unique(page, 'email-address-input')).toBeVisible();
    await page.evaluate(/** 等待字体加载完成。 */ async () => { await document.fonts.ready; });
    const metrics = await label.evaluate(/** 读取显示标签的布局和实际内容宽度。
     * @param element - 邮箱字段标签。 */ element => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));
    console.log(language.code, language.label, metrics);
    expect.soft(metrics.scrollWidth, '邮箱标签横向完整可见').toBeLessThanOrEqual(metrics.clientWidth + 1);
    expect.soft(metrics.scrollHeight, '邮箱标签纵向完整可见').toBeLessThanOrEqual(metrics.clientHeight + 1);
  });
}
