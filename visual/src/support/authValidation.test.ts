import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from '@playwright/test';

test('视觉登录态默认通过 Staging 公共入口校验账户', /**
 * 不连接后端，只在 Playwright HTTP 边界记录真实校验函数选择的地址。
 * @param context - 当前 Node 测试上下文。
 */ async context => {
  const originalEnvironment = process.env;
  process.env = { ...originalEnvironment, VISUAL_API_BASE_URL: '' };
  context.after(/** 恢复本机原有环境变量。 */ () => { process.env = originalEnvironment; });
  const { waitForSignInState } = await import('./authValidation');
  const requests: string[] = [];
  const page = {
    evaluate: /** 模拟页面中的已登录缓存。 */ async () => ({
      userId: 'visual-user', accessToken: 'fixture-token', tokenType: 'Bearer',
    }),
    request: {
      get: /**
       * 记录账号校验的请求地址。
       * @param url - 待校验的账号接口地址。
       */ async (url: string) => {
        requests.push(url);
        return { status: /** 返回成功状态以验证请求目标。 */ () => 200 };
      },
    },
    waitForTimeout: /** 轮询无需真实等待，接口在当前轮次返回。 */ async () => {},
  } as unknown as Page;

  assert.equal(await waitForSignInState(page), 'signedIn');
  assert.deepEqual(requests, ['https://api.shafayouxi.org/v11/user/visual-user/account']);
});
