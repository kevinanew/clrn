import { type BrowserContext, expect, type Response, type Page } from '@playwright/test';
import { environment } from './environment';
import { confirmStagingNotice } from './staging-notice';
import { installTutorialHandler } from './tutorials';

const RETRYABLE_NAVIGATION_ERRORS =
  /(?:page\.goto: Timeout \d+ms exceeded|net::ERR_(?:CONNECTION_(?:ABORTED|CLOSED|RESET)|NETWORK_CHANGED|TIMED_OUT|SSL_PROTOCOL_ERROR)|is interrupted by another navigation to "chrome-error:\/\/chromewebdata\/")/;
const RETRY_DELAY_MS = 1_000;

/**
 * 打开部署站点并处理首次 staging 确认提示。
 * @param page - 执行操作的 Playwright 页面。
 * @param url - 要访问的站点或本机服务地址。
 */
export async function gotoDeployedSite(page: Page, url: string): Promise<Response | null> {
  // 一次原始请求加两次重试：短暂断连可以恢复，持续故障仍会在同一用例中失败。
  const maximumAttempts = 3;
  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    const result = await navigateAttempt(page, url, attempt, maximumAttempts);
    if (result) return result.response;
  }

  throw new Error(`无法导航到 ${url}`);
}

/**
 * 为新浏览器上下文预置语言和设备标识。
 * @param context - 首次导航前配置的浏览器上下文。
 */
export async function initializePage(context: BrowserContext): Promise<void> {
  await context.addInitScript(/** 初始化弱网测试使用的固定语言与设备标识。 */ () => {
    window.localStorage.setItem('app.language.code.key', 'zh-Hans');
    window.localStorage.setItem('deviceId', 'e2e-weak-network-device-id');
  });
}

/**
 * 打开部署站点，处理 staging 提示并等待大厅就绪。
 * @param page - 执行操作的 Playwright 页面。
 */
export async function openHall(page: Page): Promise<void> {
  await installTutorialHandler(page);
  await page.goto(environment.stagingUrl, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('hall-screen').or(page.getByTestId('staging-dialog')).first())
    .toBeVisible({ timeout: 60_000 });
  await confirmStagingNotice(page);
  await expect(page.locator('[data-testid="hall-screen"]')).toBeVisible({ timeout: 60_000 });
  await dismissAppAlert(page);
}

/**
 * 从登录入口切换到用户名和密码登录表单。
 * @param page - 执行操作的 Playwright 页面。
 */
export async function openUsernameLogin(page: Page): Promise<void> {
  await page.locator('[data-testid="hall-sign-in-button"]').click({ timeout: 30_000 });
  await page.locator('[data-testid="username-or-email-sign-in-button"]').click({ timeout: 30_000 });
  await expect(page.locator('[data-testid="username-input"]')).toBeVisible();
}

/**
 * 使用环境配置的账号从真实界面登录，并等待大厅认证状态成立。
 * @param page - 执行操作的 Playwright 页面。
 */
export async function signIn(page: Page): Promise<void> {
  await openUsernameLogin(page);
  await page
    .locator('[data-testid="username-input"] input, input[data-testid="username-input"]')
    .first()
    .fill(environment.testUsername);
  await page
    .locator('[data-testid="password-input"] input, input[data-testid="password-input"]')
    .first()
    .fill(environment.testPassword);
  await page.locator('[data-testid="sign-in-button"]:visible').last().click();
  await expect(page.locator('[data-testid="hall-user-level-text"]')).toBeVisible({
    timeout: 90_000,
  });
  await dismissAppAlert(page);
  await page
    .getByRole('dialog')
    .filter({ hasText: '用户隐私策略概要' })
    .getByText('同意', { exact: true })
    .click({ force: true, timeout: 2_000 })
    .catch(/** 忽略本次可选操作的失败，让后续清理或就绪检查继续。 */ () => undefined);
  await dismissAppAlert(page);
}

/**
 * 关闭当前应用提示弹窗，避免遮挡后续操作。
 * @param page - 执行操作的 Playwright 页面。
 */
async function dismissAppAlert(page: Page): Promise<void> {
  await page
    .locator('[data-testid="alert-ok-button"]')
    .first()
    .click({ timeout: 2_000 })
    .catch(/** 忽略本次可选操作的失败，让后续清理或就绪检查继续。 */ () => undefined);
  await page
    .getByRole('dialog')
    .getByText('好的', { exact: true })
    .click({ force: true, timeout: 2_000 })
    .catch(/** 忽略本次可选操作的失败，让后续清理或就绪检查继续。 */ () => undefined);
}

/**
 * 识别原有允许重试的瞬时导航错误。
 * @param error - 导航错误。
 */
function retryableNavigation(error: unknown): boolean {
  return error instanceof Error && RETRYABLE_NAVIGATION_ERRORS.test(error.message);
}

/**
 * 只对剩余预算内的瞬时错误等待，最终错误原样传播。
 * @param page - 当前页面。
 * @param url - 入口地址。
 * @param attempt - 当前尝试次数。
 * @param maximumAttempts - 原有三次上限。
 */
async function navigateAttempt(page: Page, url: string, attempt: number, maximumAttempts: number): Promise<{ response: Response | null } | undefined> {
  try { return { response: await page.goto(url, { waitUntil: 'domcontentloaded' }) }; }
  catch (error) { await waitForNavigationRetry(error, attempt, maximumAttempts); }
}

/**
 * 保留递增等待与原有错误传播，不扩大重试预算。
 * @param error - 本次失败。
 * @param attempt - 当前次数。
 * @param maximumAttempts - 允许次数。
 */
async function waitForNavigationRetry(error: unknown, attempt: number, maximumAttempts: number): Promise<void> {
  if (attempt >= maximumAttempts || !retryableNavigation(error)) throw error;
  await new Promise(/** 等待当前重试间隔。
   * @param resolve - 等待结束通知。 */ resolve => setTimeout(resolve, RETRY_DELAY_MS * attempt));
}
