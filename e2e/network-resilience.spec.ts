import assert from 'node:assert/strict';
import type { TestInfo } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from './helpers/mitmproxy';
import { initializePage, openHall, openUsernameLogin, signIn } from './helpers/page';
import { clickAfterSignInNotices } from './cases/_shared/sign-in-notices';
import { diagnosticCaseDirectory } from './helpers/diagnostic-log';

/**
 * 真实 staging 页面上的弱网行为回归。
 *
 * 浏览器通过每例独立的 mitmproxy 访问站点，代理在目标接口注入延迟或断连。
 * 失败时保留页面错误上下文；含私有登录密码的网络 trace 不写入报告。
 */
test.describe('H5 弱网行为', /** 覆盖H5 弱网行为。 */ () => {
  test.setTimeout(150_000);

  test.beforeEach(/** 每个弱网用例开始前初始化浏览器存储与页面环境。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ context }) => {
    await initializePage(context);
  });

  test('大厅首屏超时显示提示，重试后恢复真实牌局列表', /** 验证大厅首屏超时显示提示，重试后恢复真实牌局列表。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, mitmproxy }) => {
    await mitmproxy.inject('hall-timeout');

    await openHall(page);

    await expect(page.locator('[data-testid="hall-api-error-alert"]')).toBeVisible({
      timeout: 45_000,
    });
    await expect(page.locator('[data-testid="hall-api-retry-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="hall-screen"]')).toBeVisible();
    expect((await mitmproxy.status()).interceptedRequests).toBeGreaterThan(0);

    // 不只验证有“重试”按钮：解除故障后按真实入口重试，并等待真实列表恢复。
    await mitmproxy.clear();
    const recovered = page.waitForResponse(/** 匹配`/public/v1/hall_matching/available.json` 的响应，避免捕获其他请求。
 * @param response - 当前收到的接口响应。 */ response =>
      new URL(response.url()).pathname === '/public/v1/hall_matching/available.json');
    await page.getByTestId('hall-api-retry-button').click();
    expect((await recovered).ok(), '重试应重新请求并取得大厅配置').toBe(true);
    await expect(page.getByTestId('hall-api-error-alert')).not.toBeVisible();
    const room = page.getByTestId('match-game-item-texas_holdem-tourists');
    await expect(room.getByTestId('match-game-bet-info')).toHaveText(/^\d+\s*\/\s*\d+$/);
    if (process.env.CLRN_ASSERT_PROXY_DIAGNOSTICS === '1') await assertHallDiagnostics(test.info());
  });

  test('用户名登录接口失败后退出 loading 并显示错误提示', /** 验证用户名登录接口失败后退出 loading 并显示错误提示。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, mitmproxy }) => {
    await mitmproxy.inject('login-failure');

    await openHall(page);
    await openUsernameLogin(page);
    await page
      .locator('[data-testid="username-input"] input, input[data-testid="username-input"]')
      .first()
      .fill('weaknetwork');
    await page
      .locator('[data-testid="password-input"] input, input[data-testid="password-input"]')
      .first()
      .fill('weaknetwork');
    await page.locator('[data-testid="sign-in-button"]:visible').last().click();

    await expect(page.locator('[data-testid="username-sign-in-error-alert"]')).toBeVisible();
    await expect(page.locator('[data-testid="sign-in-button"]:visible').last()).toContainText(
      '登录或注册',
    );
    expect((await mitmproxy.status()).interceptedRequests).toBeGreaterThan(0);
  });

  test('邮箱存在查询期间重复点击只发送一次请求', /** 验证邮箱查询挂起期间提交按钮禁用且拒绝重复点击。
 * @param root0 - 当前页面和隔离代理。 */ async ({ page, mitmproxy }) => {
    await mitmproxy.inject('email-query-pending');
    await openHall(page);
    await openUsernameLogin(page);
    await page.getByTestId('username-input').fill('formcheck@example.invalid');
    await page.getByTestId('password-input').fill('formcheck123');
    const submit = page.locator('#username-or-email-submit-button:visible');
    await submit.click();
    await expect.poll(/** 轮询代理的认证请求计数。 */ async () => (await mitmproxy.status()).interceptedRequests).toBe(1);
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    // 以实际坐标点击，避免 Playwright 自身的禁用检测屏蔽应用行为。
    const bounds = await submit.boundingBox();
    if (!bounds) throw new Error('登录提交按钮不可见');
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    expect((await mitmproxy.status()).interceptedRequests).toBe(1);
  });

  test('俱乐部列表接口失败时展示降级界面并允许重试', /** 验证俱乐部列表接口失败时展示降级界面并允许重试。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, mitmproxy }) => {
    await openHall(page);
    await signIn(page);

    await mitmproxy.inject('club-failure');

    // 新账号可能收到救济金或隐私提示，先通过已知按钮处理，再执行实际点击。
    await clickAfterSignInNotices(page, 'club-tab');

    await expect(page.locator('[data-testid="club-list-load-error"]')).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('[data-testid="club-list-retry-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="club-tab-screen"]')).toBeVisible();
    const requestsBeforeRetry = (await mitmproxy.status()).interceptedRequests;
    expect(requestsBeforeRetry).toBeGreaterThan(0);

    await page.locator('[data-testid="club-list-retry-button"]').click();
    await expect(page.locator('[data-testid="club-list-load-error"]')).not.toBeVisible();
    await expect.poll(/** 重复读取`(await mitmproxy.status()).interceptedRequests`，直到满足外层等待断言。 */ async () => (await mitmproxy.status()).interceptedRequests)
      .toBeGreaterThan(requestsBeforeRetry);
    // 代理命中只说明重试已开始，客户端的回退请求可能仍在进行。
    // 保持故障，直到界面重新进入可重试的错误状态。
    await expect(page.locator('[data-testid="club-list-load-error"]')).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('[data-testid="club-list-retry-button"]')).toBeVisible();
    await mitmproxy.clear();
    const recovered = page.waitForResponse(/** 匹配`/v10/club` 的响应，避免捕获其他请求。
 * @param response - 当前收到的接口响应。 */ response => {
      const url = new URL(response.url());
      return response.request().method() !== 'OPTIONS'
        && url.pathname === '/v10/club' && url.searchParams.has('user_id');
    });
    await page.locator('[data-testid="club-list-retry-button"]').click();
    expect((await recovered).ok(), '解除故障后应取得真实俱乐部列表').toBe(true);
    await expect(page.locator('[data-testid="club-list-load-error"]')).not.toBeVisible();
  });
});

type HallDiagnostic = {
  origin: string;
  operation: string;
  path: string;
  event: string;
  sequence: number;
  attempt: number;
  operationId: string;
  sessionId: string;
  build: string;
  response?: string;
  httpStatus?: number;
  errorCategory?: string;
};

/**
 * 从真正生成的浏览器附件读取大厅公共 API 事件，排除浏览器自己的网络日志。
 * @param info - 当前 Playwright 测试身份。
 */
async function readHallDiagnostics(info: TestInfo): Promise<HallDiagnostic[]> {
  const log = await readFile(path.join(diagnosticCaseDirectory(info), 'browser.jsonl'), 'utf8');
  return log.trim().split('\n').map(/** 从同一测试的 JSONL 附件读取单条事件。
   * @param line - 单行 JSON。 */ (line): HallDiagnostic => JSON.parse(line))
    .filter(/** 只分析该公共接口实际发出的应用事件。
     * @param event - 浏览器附件中的诊断事件。 */ event => event.origin === 'application'
      && event.operation === 'public-http' && event.path === '/public/v1/hall_matching/available.json');
}

/**
 * 验证真正的大厅超时，以及点击重试后的独立成功请求。
 * @param info - 当前 Playwright 测试身份。
 */
async function assertHallDiagnostics(info: TestInfo): Promise<void> {
  const expectedBuild = process.env.CLRN_EXPECTED_APPLICATION_COMMIT;
  assert.ok(expectedBuild, '请用已校验的固定 H5 Release 执行诊断验收');
  const events = await readHallDiagnostics(info);
  const failed = events.find(/** 仅认定应用实际分类为超时的请求失败。
   * @param event - 大厅诊断事件。 */ event => event.event === 'http.failed' && event.errorCategory === 'timeout');
  assert.ok(failed, '首次大厅超时应保留应用诊断');
  expect(failed.response).toBe('unavailable');
  expect(failed.httpStatus).toBeUndefined();
  expect(failed.build).toMatch(/^[a-f0-9]{7,40}$/);
  expect(expectedBuild.startsWith(failed.build)).toBe(true);
  const operation = events.filter(/** 关联同一应用会话中请求的起点和结果。
   * @param event - 大厅诊断事件。 */ event => event.sessionId === failed.sessionId && event.operationId === failed.operationId);
  const start = operation.find(/** 匹配产生本次超时的同一次发送。
   * @param event - 同一应用操作的事件。 */ event => event.event === 'http.start' && event.attempt === failed.attempt);
  assert.ok(start, '同一次超时应能关联请求起点');
  expect(start.sequence).toBeLessThan(failed.sequence);
  const recovered = events.find(/** 获取随后从浏览器读到的实际成功响应。
   * @param event - 单次大厅请求事件。 */ event => event.event === 'http.succeeded' && event.sequence > failed.sequence);
  assert.ok(recovered, '点击重试并恢复大厅应保存成功诊断');
  expect(recovered.sessionId).toBe(failed.sessionId);
  expect(recovered.operationId).not.toBe(failed.operationId);
  expect(recovered.response).toBe('received');
  expect(recovered.httpStatus).toBe(200);
}
