/** 在真实测试账号租约内，对丢失建房响应的场景准备安全回收。 */
import { prepareTestAccountRooms } from '../../../scripts/prepare-test-account-rooms.mjs';
export type Account = { userId: string; username: string; authorization: string };

export type RoomGameType = 'texas_react_native' | 'zhajinhua';
type RecoverRoom = () => Promise<void>;

/** 只有账号分配入口注入的本轮 userId 和用户名同时匹配，才允许房间归属检查及安全回收。
 * @param account - 从真实应用读取的当前账号。
 * @param gameType - 本次提交的界面玩法。
 * @param env - 当前账号租约环境。
 * @param prepare - 已有严格房间校验及清理实现。
 */
export async function prepareOrphanRoomRecovery(account: Account, gameType: RoomGameType,
  env = process.env, prepare = prepareTestAccountRooms): Promise<RecoverRoom | undefined> {
  if (env.CLRN_TEST_ACCOUNT_LEASED_USER_ID !== account.userId || env.VISUAL_USERNAME !== account.username) return;
  const houseId = await prepare(account, { requireEmpty: true });
  return /** 仅回收同一私人屋内、唯一匹配当前玩法且尚未开始的 TestRoom。 */ async () => {
    await prepare(account, { expectedRoom: { houseId, gameType: actualGameType(gameType) } });
  };
}

/** 将可见建房测试标识映射为真实后端玩法。
 * @param gameType - 本次提交的界面玩法。
 */
function actualGameType(gameType: RoomGameType): 'texas_holdem' | 'zhajinhua' {
  return gameType === 'texas_react_native' ? 'texas_holdem' : gameType;
}
