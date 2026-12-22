/** 确认只有本轮已验证测试账号可启动安全回收。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareOrphanRoomRecovery } from './orphanRoomRecovery';

const account = { userId: '11111111-2222-4333-8444-555555555555', username: 'local-fixture', authorization: 'Bearer fixture' };
const houseId = '22222222-2222-4333-8444-555555555555';

test('缺少实际租约或当前登录用户不匹配时不操作房间', /** 核对不在账号租约内时完全跳过。 */ async () => {
  for (const env of [{}, { CLRN_TEST_ACCOUNT_LEASED_USER_ID: account.userId, VISUAL_USERNAME: 'other' },
    { CLRN_TEST_ACCOUNT_LEASED_USER_ID: houseId, VISUAL_USERNAME: account.username }]) {
    const recover = await prepareOrphanRoomRecovery(account, 'texas_react_native', env,
      /** 没有合法账号租约不应访问房间。 */ async () => { throw new Error('意外房间请求'); });
    assert.equal(recover, undefined);
  }
});

test('账号租约匹配时提交前只读空房，恢复时限定精确房屋及真实玩法', /** 验证准备、提交后的回收分别受到限制。 */ async () => {
  const calls: unknown[] = [];
  const recover = await prepareOrphanRoomRecovery(account, 'texas_react_native',
    { CLRN_TEST_ACCOUNT_LEASED_USER_ID: account.userId, VISUAL_USERNAME: account.username },
    /** 记录对共享安全房间实现的参数。
     * @param session - 已验证会话。
     * @param options - 本次房间约束。 */ async (session, options) => {
      assert.equal(session, account);
      calls.push(options);
      return houseId;
    });
  assert.deepEqual(calls, [{ requireEmpty: true }]);
  assert.ok(recover);
  await recover();
  assert.deepEqual(calls, [{ requireEmpty: true }, { expectedRoom: { houseId, gameType: 'texas_holdem' } }]);
});
