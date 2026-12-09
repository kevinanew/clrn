import assert from 'node:assert/strict';
import test from 'node:test';
import type { APIRequestContext } from '@playwright/test';
import { deletePrivateGameRoom, ensureRoomBalance } from './room';

const room = { roomId: '11111111-2222-4333-8444-555555555555',
  apiOrigin: 'https://unavailable-regional-proxy.invalid', authorization: 'Bearer test-session' };

test('补钻后的余额达到目标即就绪，之前的房费退款可以使余额高于目标',
  /** 从真实测试辅助函数验证补钻和退款交错时的余额确认。
   * @param context - 当前测试上下文。 */ async context => {
    const originalEnvironment = process.env;
    context.after(/** 恢复测试进程原环境。 */ () => { process.env = originalEnvironment; });
    process.env = { ...originalEnvironment, VISUAL_USERNAME: 'laiwanvisual01', TESTING_API_TOKEN: 'test-token' };
    const account = { userId: room.roomId, username: 'laiwanvisual01', authorization: room.authorization };
    const balances = [8, 59, 70];
    let reads = 0;
    const request = { put: /** 依次返回补钻前、余额尚未达到目标和退款后的余额。 */ async () => {
      const balance = balances[Math.min(reads++, balances.length - 1)];
      return {
        status: /** 返回钱包读取状态。 */ () => 200,
        ok: /** 返回钱包读取是否成功。 */ () => true,
        json: /** 返回钱包的钻石余额。 */ async () => ({ ok: true, result: { currencies: [{ code: 'diamond', balance }] } }),
        dispose: /** 模拟释放响应。 */ async () => {},
      };
    } } as unknown as APIRequestContext;
    const topUp = context.mock.fn(
      /** 核对建房辅助函数发出的补钻参数，再返回精确的目标值。
       * @param url - 请求地址。
       * @param options - 补钻请求参数。 */ async (url: unknown, options?: RequestInit) => {
        assert.equal(url, `https://api.shafayouxi.org/public/v1/wallet/${account.userId}/set_balance/testing`);
        assert.equal(options?.method, 'POST');
        assert.equal(options?.body, JSON.stringify({ currency_name: 'diamond', balance: '60' }));
        return { status: 200, body: { ok: true,
          result: { wallet_id: account.userId, currency_name: 'diamond', balance: '60' } } };
      });
    await ensureRoomBalance(request, account, topUp);
    assert.equal(topUp.mock.callCount(), 1);
    assert.equal(reads, 3);
  });

test('收尾使用固定 staging 入口删除本轮房间，不依赖客户端地区代理', /** 验证收尾使用固定 staging 入口删除本轮房间，不依赖客户端地区代理。
 * @param context - 当前浏览器或测试上下文。 */ async context => {
  const requests: { url: unknown; options: RequestInit | undefined }[] = [];
  context.mock.method(globalThis, 'fetch', /** 记录房间清理请求并返回有效响应，供请求参数断言使用。
 * @param url - 当前操作使用的 url。
 * @param options - 当前操作使用的 options。 */ async (url: unknown, options?: RequestInit) => {
    requests.push({ url, options });
    return Response.json({ ok: true });
  });
  await deletePrivateGameRoom(room);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `https://api.shafayouxi.org/v1/room/${room.roomId}`);
  assert.equal(requests[0].options?.method, 'DELETE');
  assert.deepEqual(requests[0].options?.headers, { Authorization: room.authorization });
  assert.equal(requests[0].options?.redirect, 'error');
  assert.ok(requests[0].options?.signal instanceof AbortSignal);
  await assert.rejects(deletePrivateGameRoom({ ...room, roomId: '../other' }), /有效 UUID/);
  assert.equal(requests.length, 1);
});

test('清理失败不会被当作测试成功', /** 验证清理失败不会被当作测试成功。
 * @param context - 当前浏览器或测试上下文。 */ async context => {
  for (const response of [Response.json({ ok: false }), new Response('failed', { status: 503 })]) {
    context.mock.method(globalThis, 'fetch', /** 提供当前预设的房间接口响应。 */ async () => response);
    await assert.rejects(deletePrivateGameRoom(room), new RegExp(`method=DELETE operation=room-delete source=laiwan_proxy status=${response.status} response=received reason=${response.ok ? 'business-rejected' : 'http-error'}`));
    context.mock.restoreAll();
  }
});
