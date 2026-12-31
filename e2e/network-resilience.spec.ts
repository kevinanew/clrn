import type { Page, Request } from '@playwright/test';
import { expect, test } from './helpers/mitmproxy';
import { initializePage, openHall, openUsernameLogin, signIn } from './helpers/page';
import { clickAfterSignInNotices } from './cases/_shared/sign-in-notices';
import { environment } from './helpers/environment';
import type { Mitmproxy } from './helpers/mitmproxy-client';
import { confirmStagingNotice } from './helpers/staging-notice';

const healthPath = '/node/v1/status';
const hallPath = '/public/v1/hall_matching/available.json';
const standbyScene = 'public-api-standby';
type StandbyOutcome = 'release' | 'expire';
type StandbySignal = { event: string; timeoutMs?: number };

/** 匹配浏览器实际发出的读取请求，避免把跨域预检算成探测或业务请求。
 * @param request - 当前浏览器请求。
 * @param path - 本用例精确匹配的接口路径。 */
function readsPath(request: Request, path: string): boolean {
  return request.method() === 'GET' && new URL(request.url()).pathname === path;
}

/** 记录实际健康请求、首台响应前的并发和结束时的取消。
 * @param page - 进行真实初始化的新页面。 */
function watchHealthRequests(page: Page) {
  const pending = new Set<Request>();
  const state = { pending, initialPeak: 0, cancelled: 0 };
  let selected = false;
  page.on('request', /** 记录匹配的健康 GET，不改写任何请求。
   * @param request - 当前启动的网络请求。 */ request => {
    if (!readsPath(request, healthPath)) return;
    pending.add(request);
    if (!selected) state.initialPeak = Math.max(state.initialPeak, pending.size);
  });
  page.on('response', /** 第一个健康响应由代理单独放行；从此开始观察后台探测。
   * @param response - 实际浏览器收到的响应。 */ response => {
    if (readsPath(response.request(), healthPath) && response.ok()) selected = true;
  });
  page.on('requestfinished', /** 已完成请求不再占用并发。
   * @param request - 完成的实际请求。 */ request => pending.delete(request));
  page.on('requestfailed', /** 只把浏览器明确报告的取消计入结果。
   * @param request - 失败或取消的实际请求。 */ request => {
    if (pending.delete(request)) state.cancelled += Number(request.failure()?.errorText === 'net::ERR_ABORTED');
  });
  return state;
}

/** 记录应用的备用结果和实际调度额度，不读取节点标识。
 * @param page - 本例实际启动的页面。 */
async function watchStandbySignals(page: Page) {
  const signals: StandbySignal[] = [];
  const limits: number[] = [];
  await page.exposeFunction('__recordStandbySignal', /** 收集备用状态及预算。
   * @param signal - 应用发出的备用状态及可选预算。 */ (signal: StandbySignal) => signals.push(signal));
  await page.exposeFunction('__recordStandbyLimit', /** 收集后台实际使用的并发限制。
   * @param limit - 后台调度可用的并发槽位数。 */ (limit: number) => limits.push(limit));
  await page.addInitScript(`window.addEventListener('laiwan:connection-diagnostic', ({ detail }) => {
    if (['selection.standby-ready', 'selection.standby-deadline'].includes(detail.event)) {
      window.__recordStandbySignal({ event: detail.event, timeoutMs: detail.timeoutMs });
    }
    if (detail.event === 'selection.start' && detail.phase !== 'Bootstrap host') {
      window.__recordStandbyLimit(detail.limit);
    }
  });`);
  return { signals, limits };
}

/** 先允许首台健康响应，直到首个大厅读取开始才考虑释放剩余响应。
 * @param page - 已确认测试版的实际页面。
 * @param proxy - 当前浏览器使用的隔离代理。
 * @param signals - 已收到的备用状态。
 * @param pendingProbes - 浏览器实测仍在途的健康请求。
 * @param outcome - 是否允许备用成功。 */
async function startHallBeforeStandby(page: Page, proxy: Mitmproxy, signals: StandbySignal[],
  pendingProbes: Set<Request>, outcome: StandbyOutcome) {
  const firstHallRead = page.waitForRequest(/** 等待大厅真正发出读取。
   * @param request - 当前启动的网络请求。 */ request => readsPath(request, hallPath));
  await proxy.command('fixtures/select', { name: standbyScene, phase: 'first' });
  await firstHallRead;
  expect(signals, '发出第一个大厅请求时，备用仍在等待且预算尚未耗尽').toEqual([]);
  expect(pendingProbes.size, '首台就绪后最多保留一条探测请求').toBeLessThanOrEqual(1);
  if (outcome === 'release') await proxy.command('fixtures/select', { name: standbyScene, phase: 'release' });
}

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

  for (const outcome of ['release', 'expire'] as const) {
    test(`首台健康即进入大厅，备用${outcome === 'release' ? '随后就绪' : '到期取消'}`, /** 用受控健康响应和真实大厅读取验证启动、备用与取消。
     * @param fixtures - 本例独立的浏览器页面及其网络代理。 */ async ({ page, mitmproxy }) => {
      const health = watchHealthRequests(page);
      const { signals, limits } = await watchStandbySignals(page);
      await mitmproxy.command('fixtures/select', { name: standbyScene, phase: 'hold' });
      try {
        await page.goto(environment.stagingUrl, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('staging-dialog')).toBeVisible({ timeout: 60_000 });
        await confirmStagingNotice(page);
        await expect.poll(/** 等初始三台探测已发出。
         * @returns 首台返回前的请求峰值。 */ () => health.initialPeak).toBe(3);
        await expect(page.getByTestId('hall-screen')).toBeHidden();
        const [hallResponse] = await Promise.all([
          page.waitForResponse(/** 保留第一个真实业务响应。
           * @param response - 当前收到的网络响应。 */ response => readsPath(response.request(), hallPath)),
          startHallBeforeStandby(page, mitmproxy, signals, health.pending, outcome),
        ]);
        expect(hallResponse.ok()).toBe(true);
        await expect(page.getByTestId('hall-screen')).toBeVisible();
        // 清单仍在等待时，预算截止也可以保存已经返回的健康备用。
        const expectedSignals = outcome === 'release'
          ? expect.arrayContaining([{ event: 'selection.standby-ready', timeoutMs: undefined }])
          : [{ event: 'selection.standby-deadline', timeoutMs: 2500 }];
        await expect.poll(/** 等应用主动完成备用阶段。
         * @returns 已见到的备用结束及其预算。 */ () => signals).toEqual(expectedSignals);
        await expect.poll(/** 检查真实网络在本轮结束后没有留存探测。
         * @returns 仍在途的健康请求数。 */ () => health.pending.size).toBe(0);
        // Chromium 可以在下一条请求开始后才上报旧请求已超时，改用应用的实际后台额度区分槽位。
        expect(Math.max(0, ...limits)).toBeLessThanOrEqual(1);
        expect(health.cancelled).toBeGreaterThanOrEqual(outcome === 'release' ? 1 : 2);
      } finally {
        await mitmproxy.command('fixtures/select', { name: standbyScene, phase: 'release' });
      }
    });
  }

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
