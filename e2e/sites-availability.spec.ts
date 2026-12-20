import { expect, type Response, type Page, test } from './helpers/diagnostic-test';
import { expectBuildVersion, expectSiteReady } from './helpers/assertions';
import { environment } from './helpers/environment';
import { gotoDeployedSite } from './helpers/page';
import { sites } from './helpers/sites';

/**
 * 已部署 H5 站点可用性冒烟：页面可打开、标题正确、应用根节点已挂载。
 *
 * Staging: E2E_STAGING_URL 环境变量指定的站点。
 * Production:
 *   - https://h5.laiwan.life/
 *   - https://h5.laiwanpai.com/
 *   - https://h5.goplay360.com/
 */
test('站点导航遇到瞬态网络错误时有限重试', /** 验证站点导航遇到瞬态网络错误时有限重试。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page }) => {
  let attempts = 0;
  let timedOutAttemptStartedAt = 0;
  let timedOutAttemptElapsed = 0;
  await page.route('https://navigation-retry.invalid/', /** 依次注入连接关闭、超时与成功响应，验证站点导航重试。
 * @param route - 当前拦截的网络请求。 */ async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await route.abort('connectionclosed');
      return;
    }
    if (attempts === 2) {
      timedOutAttemptStartedAt = Date.now();
      await new Promise(/** 等待短暂延迟后提供超时场景的响应。
 * @param resolve - 完成当前异步等待的通知。 */ (resolve) => setTimeout(resolve, 300));
      timedOutAttemptElapsed = Date.now() - timedOutAttemptStartedAt;
      await route.abort('timedout');
      return;
    }
    await route.fulfill({ contentType: 'text/html', body: '<main>ready</main>' });
  });

  const response = await gotoDeployedSite(page, 'https://navigation-retry.invalid/');

  expect(response?.ok()).toBeTruthy();
  expect(attempts).toBe(3);
  expect(timedOutAttemptElapsed).toBeGreaterThanOrEqual(250);
});

test('站点导航在退避后重试可恢复的网络错误', /** 验证站点导航在退避后重试可恢复的网络错误。 */ async () => {
  let attempts = 0;
  const attemptStartedAt: number[] = [];
  const page = {
    /** 模拟两次临时导航失败和第三次成功，记录重试次数及时间。 */
    goto: async () => {
      attemptStartedAt.push(Date.now());
      attempts += 1;
      if (attempts === 1) {
        throw new Error('page.goto: net::ERR_CONNECTION_CLOSED at https://h5.laiwanpai.com/');
      }
      if (attempts === 2) {
        throw new Error(
          'Navigation to "https://h5.laiwanpai.com/" is interrupted by another navigation to "chrome-error://chromewebdata/"',
        );
      }
      return {
        /** 返回测试响应的预设 HTTP 成功状态。 */
        ok: () => true } as Response;
    },
  } as unknown as Page;

  const response = await gotoDeployedSite(page, 'https://h5.laiwanpai.com/');

  expect(response?.ok()).toBeTruthy();
  expect(attempts).toBe(3);
  expect(attemptStartedAt[1] - attemptStartedAt[0]).toBeGreaterThanOrEqual(900);
  expect(attemptStartedAt[2] - attemptStartedAt[1]).toBeGreaterThanOrEqual(1_900);
});

test('站点导航瞬态 TLS 协议错误后恢复', /** 验证 TLS 握手失败仍可在有限重试内恢复。 */ async () => {
  const url = 'https://h5.laiwan.life/';
  let attempts = 0;
  const page = {
    /** 模拟第一次 TLS 握手失败，随后收到成功响应。 */
    goto: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error(`page.goto: net::ERR_SSL_PROTOCOL_ERROR at ${url}`);
      return { /** 模拟正常 HTTP 响应。 */ ok: () => true } as Response;
    },
  } as unknown as Page;

  const response = await gotoDeployedSite(page, url);
  expect(response?.ok()).toBeTruthy();
  expect(attempts).toBe(2);
});

test('站点导航持续 TLS 协议错误时仍失败', /** 验证持续 TLS 握手失败最终传播原始错误。 */ async () => {
  const url = 'https://h5.laiwan.life/';
  const error = new Error(`page.goto: net::ERR_SSL_PROTOCOL_ERROR at ${url}`);
  let attempts = 0;
  const page = {
    /** 模拟每次 TLS 握手均失败。 */
    goto: async () => {
      attempts += 1;
      throw error;
    },
  } as unknown as Page;

  await expect(gotoDeployedSite(page, url)).rejects.toThrow(error);
  expect(attempts).toBe(3);
});

test('站点导航自身超时时重试三次后终止', /** 验证站点导航自身超时时重试三次后终止。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page }) => {
  const navigationAttemptTimeoutMs = 100;
  page.setDefaultNavigationTimeout(navigationAttemptTimeoutMs);
  let attempts = 0;
  await page.route('https://navigation-timeout.invalid/', /** 延迟返回页面，使导航触发指定的超时失败。
 * @param route - 当前拦截的网络请求。 */ async (route) => {
    attempts += 1;
    await new Promise(/** 延迟一秒，模拟超过导航期限的慢响应。
 * @param resolve - 完成当前异步等待的通知。 */ (resolve) => setTimeout(resolve, 1_000));
    await route.fulfill({ contentType: 'text/html', body: '<main>too late</main>' });
  });

  const startedAt = Date.now();
  await expect(gotoDeployedSite(page, 'https://navigation-timeout.invalid/')).rejects.toThrow(
    `page.goto: Timeout ${navigationAttemptTimeoutMs}ms exceeded`,
  );
  const elapsed = Date.now() - startedAt;

  expect(attempts).toBe(3);
  expect(elapsed).toBeGreaterThanOrEqual(navigationAttemptTimeoutMs * attempts - 50);
  // 两次退避合计 3 秒；此上界仍确保持续故障会在有限时间内终止。
  expect(elapsed).toBeLessThan(5_000);
});

for (const site of sites) {
  test(`${site.name} 网站可用 (${site.url})`, /** 验证$\{site.name\} 网站可用 ($\{site.url\})。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page }) => {
    const response = await gotoDeployedSite(page, site.url);

    expect(response, `应收到 HTTP 响应: ${site.url}`).not.toBeNull();
    expect(response!.ok(), `HTTP 状态应成功: ${response!.status()} ${site.url}`).toBeTruthy();

    await expectSiteReady(page, site.url);
    // 部署通知只携带 staging 提交；正式站仍执行可用性检查，不要求同步版本。
    if (site.name === 'staging' && environment.expectedBuildSha) {
      await expectBuildVersion(page, site.url);
    }
  });
}
