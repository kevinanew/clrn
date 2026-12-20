/** 检查全部可选语言的窄屏用户名/邮箱登录按钮文字是否越界。 */
import { expect, type Locator, test } from '@playwright/test';
import { openHall, prepareContext, unique } from '../../cases/_shared/page';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';

const languages = [
  { id: 'japanese', text: 'ユーザー名/メールアドレスでサインインする' },
  { id: 'english', text: 'Sign in with Username/Email' },
  { id: 'zh-hans', text: '用户名/电子邮件登录' },
  { id: 'zh-hant', text: '用戶名/電子郵件登錄' },
  { id: 'spanish', text: 'Iniciar sesión con nombre de usuario/correo electrónico' },
  { id: 'portuguese', text: 'Entrar com nome de usuário/e-mail' },
  { id: 'hindi', text: 'उपयोगकर्ता नाम / ईमेल से साइन इन करें' },
];

/**
 * 测量浏览器渲染的各行文字至按钮边缘的距离及文本容器是否完全位于按钮内。
 * @param button - 用户名/邮箱登录按钮。
 */
async function measureLabel(button: Locator) {
  return button.evaluate(/** 读取按钮、文字容器和实际文字各行的 DOM 边界。
   * @param element - 登录按钮。 */ element => {
    const bounds = element.getBoundingClientRect();
    const label = element.firstElementChild;
    if (!label) throw new Error('登录按钮缺少文字容器');
    const labelBounds = label.getBoundingClientRect();
    const range = new Range();
    range.selectNodeContents(label);
    const rects = Array.from(range.getClientRects());
    if (!rects.length) throw new Error('登录按钮无渲染文字');
    const horizontalInset = Math.min(...rects.map(/** 检查每行两侧的最小内边距。
     * @param rect - 当前文字边界。 */ rect => Math.min(rect.left - bounds.left, bounds.right - rect.right)));
    return {
      horizontalInset,
      contained: labelBounds.top >= bounds.top && labelBounds.bottom <= bounds.bottom,
    };
  });
}

test('窄屏登录按钮文字保留左右内边距且完全位于按钮内', /** 通过实际语言选择操作检查七种语言的布局。
 * @param root0 - 游客页面及隔离浏览器上下文。 */ async ({ page, context }) => {
  await prepareContext(context);
  await openHall(page);
  if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
  console.log('build', await page.locator('meta[name="build-version"]').getAttribute('content'));
  await (await unique(page, 'hall-sign-in-button')).click();
  for (const language of languages) {
    await test.step(language.id, /** 切换语言并检查已经加载的目标文案及渲染边界。 */ async () => {
      await (await unique(page, 'switch-language-button')).click();
      await (await unique(page, language.id)).click();
      await (await unique(page, 'confirm-button')).click();
      const button = await unique(page, 'username-or-email-sign-in-button');
      await expect(button).toHaveText(language.text);
      await page.evaluate(/** 等待文本字体加载，以其最终渲染尺寸判断边距。 */ async () => { await document.fonts.ready; });
      const metrics = await measureLabel(button);
      console.log(language.id, metrics);
      expect.soft(metrics.contained, language.id + ' 文字容器不得越过按钮边框').toBe(true);
      expect.soft(metrics.horizontalInset, language.id + ' 文字左右至少保留 8 CSS px').toBeGreaterThanOrEqual(8);
    });
  }
});
