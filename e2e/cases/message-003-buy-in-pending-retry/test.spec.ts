import { expect, test as accountTest } from '../_shared/read-account-fixture';
import type { Mitmproxy } from '../../helpers/mitmproxy-client';
import { withMitmproxy } from '../../helpers/mitmproxy-session';
import { unique } from '../_shared/page';
import { clickAfterSignInNotices } from '../_shared/sign-in-notices';

const test = accountTest.extend<{ buyInProxy: Mitmproxy }>({
  /** 为每个真实浏览器会话启动独立代理，退出时清理。
   * @param fixtures - 当前用例的 fixture。
   * @param use - 当前用例代理回调。
   */
  buyInProxy: async ({}, use) => {
    await withMitmproxy(/** 当前独立代理。
     * @param proxy - 已启动的代理客户端。
     */ async proxy => { await use(proxy); });
  },
  /** 登录前配置浏览器代理，默认透传所有接口。
   * @param fixtures - 当前用例的代理。
   * @param use - 浏览器代理配置回调。
   */
  proxy: async ({ buyInProxy }, use) => { await use({ server: buyInProxy.server, bypass: '<-loopback>' }); },
  ignoreHTTPSErrors: true,
});

test('MESSAGE-003：未处理带入申请查询失败及重试恢复', /** 验证真实空列表与网络错误状态独立。
 * @param fixtures - 当前浏览器及已登录的只读测试账号。
 */ async ({ page, signedInAccount, buyInProxy }) => {
  test.setTimeout(180_000);
  const pendingPath = `/v10/buy_in/auditor/${signedInAccount.userId}/applications/pending`;
  const matchesPending = /** 仅拦截本测试账号的未处理申请端点。
   * @param url - 浏览器的实际请求地址。
   */ (url: URL) => url.pathname === pendingPath;
  await buyInProxy.inject('buy-in-pending-failure', { userId: signedInAccount.userId });

  await clickAfterSignInNotices(page, 'message-tab');
  await (await unique(page, 'message-notification-item-buy-in')).click();
  const screen = await unique(page, 'game-buy-in-application-list-screen');
  const error = screen.getByTestId('buy-in-load-error-message');
  const retry = screen.getByTestId('buy-in-load-retry-button');
  const empty = screen.getByTestId('empty-page-text').filter({ hasText: '牌局消息已经全部处理' });

  await expect.poll(/** 确认代理实际拦截请求。 */ async () => (await buyInProxy.status()).interceptedRequests).toBeGreaterThan(0);
  await expect(error).toHaveText('网络有点问题，请重试');
  await expect(retry).toBeInViewport();
  await expect(empty).toHaveCount(0);

  const firstFailureCount = (await buyInProxy.status()).interceptedRequests;
  await retry.click();
  await expect.poll(/** 确认重试重新发起实际请求。 */ async () => (await buyInProxy.status()).interceptedRequests).toBeGreaterThan(firstFailureCount);
  await expect(error).toHaveText('网络有点问题，请重试');
  await expect(retry).toBeInViewport();
  await expect(empty).toHaveCount(0);

  await buyInProxy.clear();
  const responsePromise = page.waitForResponse(/** 仅观察本账号真实 GET 的响应。
   * @param response - 当前浏览器响应。
   */ response => response.request().method() === 'GET' && matchesPending(new URL(response.url())));
  await retry.click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true, result: { applications: [], next_page: '' } });
  await expect(error).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  await expect(empty).toBeInViewport();

});
