import { randomUUID } from 'node:crypto';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
import { confirmStagingNotice } from '../../helpers/staging-notice';
import { requestFailure, requestFailureReason } from '../../../scripts/request-failure.cjs';
import { installTutorialHandler } from '../../helpers/tutorials';

/**
 * 查找当前页面内唯一可见的测试元素，排除导航历史中的隐藏页面。
 * @param page - 执行操作的 Playwright 页面。
 * @param testId - 目标元素的测试标记。
 */
export async function unique(page: Page, testId: string): Promise<Locator> {
  // React Navigation 保留隐藏的历史页面，仅在当前可见页面内检查唯一性。
  const target = page.getByTestId(testId).filter({ visible: true });
  await expect(target, `${testId} 应唯一`).toHaveCount(1);
  return target;
}

/**
 * 在首次导航前设置设备标识，保留用户已选择的语言。
 * @param context - 首次导航前配置的浏览器上下文。
 * @param deviceId - 本轮浏览器使用的设备标识。
 */
export async function prepareContext(context: BrowserContext, deviceId = randomUUID()): Promise<void> {
  await context.addInitScript(/** 初始化新浏览器上下文的默认语言与设备 ID，保留已有语言选择。
 * @param device - 当前操作使用的 device。 */ (device) => {
    // 仅初始化新上下文；刷新时不能覆盖用户刚选择的语言，否则会掩盖持久化回归。
    if (!localStorage.getItem('app.language.code.key')) {
      localStorage.setItem('app.language.code.key', 'zh-Hans');
    }
    localStorage.setItem('deviceId', device);
  }, deviceId);
}

/**
 * 打开部署站点，处理 staging 提示并等待大厅就绪。
 * @param page - 执行操作的 Playwright 页面。
 */
export async function openHall(page: Page): Promise<void> {
  const response = await page.goto('/', { waitUntil: 'domcontentloaded' }).catch(/** 将大厅导航失败转成可定位且脱敏的请求诊断。
 * @param error - 当前操作抛出的错误。 */ error => {
    throw requestFailure('functional-open-hall', requestFailureReason(error));
  });
  if (!response) throw requestFailure('functional-open-hall', 'invalid-response');
  if (!response.ok()) throw requestFailure('functional-open-hall', 'http-error', response.status());
  await waitForHall(page, response.status());
}

/**
 * 在已收到导航响应后等待 UI，保留真实状态用于安全诊断。
 * @param page - 当前页面。
 * @param status - 本次导航的状态。
 */
async function waitForHall(page: Page, status: number): Promise<void> {
  try {
    await installTutorialHandler(page);
    // staging 首次访问必须确认提示后才挂载大厅。
    const ready = page.getByTestId('hall-screen').or(page.getByTestId('staging-dialog'));
    await expect(ready.first()).toBeVisible({ timeout: 60_000 });
    await confirmStagingNotice(page);
    await expect(await unique(page, 'hall-screen')).toBeVisible({ timeout: 60_000 });
  } catch {
    // 此处已收到本次导航的响应；后续UI未就绪不能丢掉可核实的GET及真实状态。
    throw requestFailure('functional-open-hall', 'invalid-response', status);
  }
}

/**
 * 从大厅进入用户名登录表单，等待输入框可见。
 * @param page - 执行操作的 Playwright 页面。
 */
export async function openLoginForm(page: Page): Promise<void> {
  await (await unique(page, 'hall-sign-in-button')).click();
  await (await unique(page, 'username-or-email-sign-in-button')).click();
  await expect(await unique(page, 'username-input')).toBeVisible();
  await expect(await unique(page, 'password-input')).toBeVisible();
}

/**
 * 通过私人房游客入口打开 320×568 英文登录方式页。
 * @param page - 当前用例的隔离页面。
 * @param context - 当前用例的浏览器上下文。
 */
export async function openNarrowSignInChooser(page: Page, context: BrowserContext) {
  await page.setViewportSize({ width: 320, height: 568 });
  await prepareContext(context);
  await context.addInitScript(
    /** 使用英语加载登录方式页和 Staging 提示。 */ () => localStorage.setItem('app.language.code.key', 'en'),
  );
  await openHall(page);
  if (environment.expectedBuildSha) {
    await expectBuildVersion(page, environment.stagingUrl);
  }
  await (await unique(page, 'personal-house-join')).tap();
  await expect(await unique(page, 'username-or-email-sign-in-button')).toBeVisible();
}
