import { expect, type Page } from '@playwright/test';
import { type Session } from '../_shared/auth';
import { readRequestJson } from '../../../visual/src/support/requestJson';

type Player = { player_id: string; net?: number };
type Action = { action_name: string; player_id?: string; table?: { players: Player[] }; players?: Player[] };
type Game = { game_id: string; actions: Action[] };

/** 读取当前用户自己的真实复盘记录，只查本轮准确牌局。
 * @param page - 当前登录页面。
 * @param account - 当前账号会话。
 * @param origin - 实际建房 API 来源。
 * @param gameId - 真实弃牌 RPC 的手牌 ID。 */
async function readGame(page: Page, account: Session, origin: string, gameId: string): Promise<Game | undefined> {
  const response = await page.request.put(`${origin}/v1/game_log/user/${account.userId}/games`, {
    headers: { Authorization: account.authorization }, data: { game_ids: [gameId] }, timeout: 15_000,
  });
  try {
    const body = await readRequestJson(response, 'holdem-game-log');
    return body.result.results.find(/** 仅查本次准确手牌。
     * @param game - 真实复盘记录。 */ (game: Game) => game.game_id === gameId);
  } finally { await response.dispose(); }
}

/** 从后端动作列表读取可验证的开始、弃牌和结算。
 * @param game - 实际手牌记录。 */
function summary(game: Game | undefined) {
  const actions = game?.actions || [];
  return {
    begin: actions.find(/** 匹配首手开始。
     * @param action - 真实动作。 */ action => action.action_name === 'begin_play'),
    fold: actions.find(/** 匹配实际弃牌。
     * @param action - 真实动作。 */ action => action.action_name === 'fold'),
    settlement: actions.find(/** 匹配实际结算。
     * @param action - 真实动作。 */ action => action.action_name === 'settlement'),
  };
}

/** 读取实际开始事件中的参与者 ID。
 * @param action - 开始事件。 */
function participants(action: Action | undefined) { return playerIds(action?.table?.players); }

/** 将实际玩家 ID 排序，便于比较双方名单。
 * @param players - 实际参与者或结算名单。 */
function playerIds(players: Player[] | undefined) {
  return players?.map(/** 提取真实用户 ID。
   * @param player - 真实玩家。 */ player => player.player_id).sort();
}

/** 双方的实际复盘必须确认当前手牌已结算，且参与者是本轮两个用户。
 * @param page - 当前登录页面。
 * @param account - 当前玩家会话。
 * @param opponent - 对手 ID。
 * @param origin - 建房 API 来源。
 * @param gameId - 真实弃牌 RPC 捕获的手牌 ID。
 * @param actor - 实际弃牌玩家 ID。 */
export async function expectSettled(page: Page, account: Session, opponent: string, origin: string, gameId: string, actor: string) {
  const ids = [account.userId, opponent].sort();
  await expect.poll(/** 等待本轮真实复盘写入。
   */ async () => {
    const game = await readGame(page, account, origin, gameId);
    const result = summary(game);
    return {
      participants: participants(result.begin),
      fold: result.fold?.player_id,
      settled: playerIds(result.settlement?.players),
    };
  }, { timeout: 45_000 }).toEqual({ participants: ids, fold: actor, settled: ids });
}
