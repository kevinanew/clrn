import { expect, test } from '../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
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

const phoneDescriptions = [
  ['pt', 'Este número de telefone permitirá entrar ou cadastrar-se automaticamente.'],
  ['en', 'This phone number will automatically sign in or sign up for you'],
  ['es', 'Este número le permitirá entrar o registrarse automáticamente'],
  ['hi', 'यह नंबर आपके लिए स्वचालित रूप से लॉगिन या पंजीकरण करेगा'],
  ['ja', 'この電話番号で自動的にログインまたは登録されます'],
  ['zh-Hans', '未使用号码验证后将自动注册账号'],
  ['zh-Hant', '未使用號碼驗證後將自動註冊賬號'],
];

for (const [language, description] of phoneDescriptions) {
  test(`AUTH-004：手机号登录自动登录注册说明使用当前语言 ${language}`, /** 验证独立游客实际打开手机号表单时的本地化说明。
   * @param fixtures - 独立浏览器页面、上下文和设备参数。 */ async ({ page, context, isMobile }) => {
    test.skip(!isMobile, '验证缺陷实际出现的手机视口');
    await page.setViewportSize({ width: 320, height: 844 });
    await context.addInitScript(/** 在新游客会话初始化语言并保留原生页面资源加载方式。
     * @param code - 当前测试语言代码。 */ code => localStorage.setItem('app.language.code.key', code), language);
    await openHall(page);
    if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
    await (await unique(page, 'personal-house-join')).click();
    await (await unique(page, 'sign-in-button')).click();
    await (await unique(page, 'country-code-selector')).click();
    // +86 在热门与完整区号列表都可能出现，任一可见的同区号选项均可选择。
    const china = page.getByTestId('country-code-list-item-86').filter({ visible: true }).first();
    await china.click();
    await expect(await unique(page, 'country-code-selector')).toContainText('+86');
    await expect(await unique(page, 'phone-number-description-text')).toHaveText(description);
  });
}
