/** 每个带入消息案例使用独立的故障代理与只读账号。 */
import { expect, test as accountTest } from '../_shared/read-account-fixture';
import type { Mitmproxy } from '../../helpers/mitmproxy-client';
import { withMitmproxy } from '../../helpers/mitmproxy-session';

export const test = accountTest.extend<{ buyInProxy: Mitmproxy }>({
  /** 为每个真实浏览器会话启动独立代理，退出时清理。
   * @param fixtures - 当前用例的 fixture。
   * @param use - 当前用例代理回调。
   */
  buyInProxy: async ({}, use) => {
    await withMitmproxy(use);
  },
  /** 登录前配置浏览器代理，默认透传所有接口。
   * @param fixtures - 当前用例的代理。
   * @param use - 浏览器代理配置回调。
   */
  proxy: async ({ buyInProxy }, use) => { await use({ server: buyInProxy.server, bypass: '<-loopback>' }); },
  ignoreHTTPSErrors: true,
});

export { expect };
