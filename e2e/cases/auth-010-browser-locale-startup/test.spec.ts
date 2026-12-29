/** 在独立游客浏览器会话中验证，缺少地区码的英语首选语言也能正常启动 H5。 */
import { expectBuildVersion } from '../../helpers/assertions';
import { expect, test } from '../../helpers/diagnostic-test';
import { environment } from '../../helpers/environment';

for (const browserLocale of ['en-US', 'en']) {
  test.describe(browserLocale, /** 为每种浏览器首选语言独立创建新会话。 */ () => {
    test.use({ locale: browserLocale });

    test(
      'AUTH-010：浏览器的英语首选语言可正常启动 H5',
      /**
       * 校验浏览器实际语言、固定构建和启动界面，捕获渲染前的无效语言标记异常。
       * @param root0 - 用例新建的游客页面。
       */
      async ({ page }) => {
        const localeErrors: string[] = [];
        page.on(
          'pageerror',
          /**
           * 记录应用启动中的语言标记异常。
           * @param error - 来自页面运行时的实际异常。
           */
          (error) => {
            if (/Invalid language tag/i.test(error.message)) localeErrors.push(error.message);
          },
        );

        const documentResponse = await page.goto(environment.stagingUrl, { waitUntil: 'domcontentloaded' });
        expect(documentResponse?.status()).toBe(200);
        if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
        else await expect(page.locator('meta[name="build-version"]')).toHaveAttribute('content', /\S/);

        const browserPreferences = await page.evaluate(
          /** 读取 Chromium 在实际页面中的首选语言及其列表。 */ () => ({
            language: navigator.language,
            languages: [...navigator.languages],
          }),
        );
        expect(browserPreferences).toEqual({ language: browserLocale, languages: [browserLocale] });

        const startup = page.getByTestId('staging-dialog').or(page.getByTestId('hall-screen')).first();
        await expect.poll(
          /** 等待应用渲染首屏，或在浏览器报告语言标记异常时结束等待。 */ async () =>
            localeErrors.length > 0 || await startup.isVisible(),
          { timeout: 45_000 },
        ).toBe(true);
        expect(localeErrors, '浏览器首选语言不应产生无效语言标记').toEqual([]);
      },
    );
  });
}
