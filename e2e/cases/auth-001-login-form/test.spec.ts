/** 验证游客用户名登录表单及窄屏 Staging 提示布局。 */
import type { Locator } from '@playwright/test';
import { expect, test } from '../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
import { openHall, openLoginForm, openNarrowSignInChooser, prepareContext, unique } from '../_shared/page';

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
      contained: Math.min(labelBounds.top - bounds.top, bounds.bottom - labelBounds.bottom) >= 0,
    };
  });
}

test('AUTH-001：窄屏登录按钮文字保留左右内边距且完全位于按钮内', /** 通过实际语言选择操作检查七种语言的布局。
 * @param root0 - 游客页面及隔离浏览器上下文。 */ async ({ page, context, isMobile }) => {
  test.skip(!isMobile, '本例验证触屏手机视口');
  await page.setViewportSize({ width: 320, height: 568 });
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
