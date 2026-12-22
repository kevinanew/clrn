import { expect, test } from '../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
import { openHall, prepareContext, unique } from '../_shared/page';

const linkLanguages = [
  { code: 'es', locale: 'es-ES', label: '西班牙语', password: 'Inicia sesión con contraseña' },
  { code: 'ja', locale: 'ja-JP', label: '日语', password: 'パスワードログイン' },
];

interface LinkRect { left: number; right: number; top: number; bottom: number }

/** 检查所有文字和控件的可用宽度以及链接间距。
 * @param layout - 当前电话登录表单实际布局。 */
function assertLinkLayout(layout: { rects: LinkRect[]; textRects: LinkRect[][]; left: number; right: number }) {
  for (const textRects of layout.textRects) expect.soft(textRects.length, '链接必须有可见文字').toBeGreaterThan(0);
  for (const rect of [...layout.rects, ...layout.textRects.flat()]) {
    expect.soft(rect.left, '链接和文字左边界').toBeGreaterThanOrEqual(layout.left - 1);
    expect.soft(rect.right, '链接和文字右边界').toBeLessThanOrEqual(layout.right + 1);
  }
  const [first, second] = layout.rects;
  const gap = Math.max(second.left - first.right, first.left - second.right, second.top - first.bottom, first.top - second.bottom);
  expect(gap, '两个链接需要至少 1px 水平或垂直间距').toBeGreaterThanOrEqual(1);
}

for (const language of linkLanguages) {
  test.describe(`AUTH-004 ${language.label} 窄屏电话登录链接`, /** 按实际浏览器语言执行各自独立游客会话。 */ () => {
    test.use({ locale: language.locale });
    test('长链接完整显示且间距清晰', /** 验证窄屏多语链接未超出父容器且保留间距。
     * @param root0 - 当前页面与浏览器上下文。
     * @param testInfo - 当前项目运行信息。 */ async ({ page, context }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', '此回归验证窄屏移动 H5 布局');
      await page.setViewportSize({ width: 320, height: 844 });
      await prepareContext(context);
      await context.addInitScript(/** 初始化当前独立会话的应用语言。
       * @param code - 语言代码。 */ code => localStorage.setItem('app.language.code.key', code), language.code);
      await openHall(page);
      if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
      await (await unique(page, 'personal-house-join')).tap();
      await (await unique(page, 'sign-in-button')).click();
      const password = await unique(page, 'password-sign-in-button');
      const forgot = password.locator('..').getByTestId('forget-password-button');
      await expect(password).toContainText(language.password);
      await expect(forgot).toBeVisible();
      const layout = await password.evaluate(/** 读取实际链接和文字的边界。
       * @param element - 密码登录链接。 */ element => {
        const row = element.parentElement!;
        const forgot = row.querySelector('[data-testid="forget-password-button"]')!;
        const passwordTitle = element.querySelector('[data-testid="password-sign-in-button-title"]')!;
        const forgotTitle = forgot.querySelector('[data-testid="forget-password-button-title"]')!;
        const rects = [element, forgot].map(/** 读取实际控件的边界。
         * @param control - 页面控件。 */ control => control.getBoundingClientRect().toJSON());
        const textRects = [passwordTitle, forgotTitle].map(/** 获取全部文字行的实际边界。
         * @param title - 当前链接文字。 */ title => {
          const range = document.createRange();
          range.selectNodeContents(title);
          return Array.from(range.getClientRects(), /** 读取文字行边界。
           * @param rect - 实际文字区域。 */ rect => rect.toJSON());
        });
        return { rects, textRects, left: row.getBoundingClientRect().left, right: Math.min(row.getBoundingClientRect().right, window.innerWidth) };
      });
      assertLinkLayout(layout);
    });
  });
}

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
