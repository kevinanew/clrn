import { requestFailure, requestFailureReason } from './request-failure.cjs';

const identifier = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 通过固定 staging 入口读取或清理测试房间，错误只包含阶段，不包含会话或响应正文。
 * @param session - 已核对身份的当前独占账号会话。
 * @param path - 接口路径。
 * @param method - 请求方法。
 * @param body - 可选请求正文。
 * @param operation - 固定的非敏感操作标识。
 * @param transport - 默认使用真实 staging HTTP 客户端，仅本机测试传入隔离客户端。
 */
async function request(session, path, method, body, operation, transport) {
  let response;
  try {
    response = await transport(`https://api.shafayouxi.org${path}`, {
      method, headers: { Authorization: session.authorization, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
  } catch (error) { throw requestFailure(operation, requestFailureReason(error)); }
  if (!response.ok) throw requestFailure(operation, 'http-error', response.status);
  const result = await response.json().catch(/** 将 JSON 解析或正文读取错误转换为保留真实状态的安全诊断。
 * @param error - 当前操作抛出的错误。 */ error => {
    throw requestFailure(operation, error instanceof SyntaxError ? 'invalid-json' : 'body-read-failed', response.status);
  });
  if (result?.ok !== true) throw requestFailure(operation, 'business-rejected', response.status);
  return { result: result.result, status: response.status };
}

/**
 * 仅识别本账号、本屋内由测试命名且从未开始、没有入座者的非官方房间。
 * @param room - 刚从服务端读取的房间详情。
 * @param session - 当前独占账号会话。
 * @param houseId - 已核对归属的私人房屋编号。
 * @param summary - 列表摘要不返回官方标志，必须随后以详情核对该字段。
 */
function recoverable(room, session, houseId, summary = false) {
  return room && identifier.test(room.room_id) && room.creator_id === session.userId
    && room.building_id === houseId && room.building_type === 'house'
    && (room.is_official === false || (summary && room.is_official === undefined)) && room.room_status === 'opening'
    && room.timer_status === 'wait_for_timing' && room.timing_at === null && room.seat_occupied === 0
    && (room.room_name === 'TestRoom' || /^E2E私局[0-9a-z]+$/.test(room.room_name));
}

/** 核对本次提交指定的房名和实际后端玩法。
 * @param room - 经归属检查的房间。
 * @param expected - 提交前已经确认的房屋及玩法。
 */
function matchesExpectedRoom(room, expected) {
  return !expected || (room.room_name === 'TestRoom' && room.game_type === expected.gameType);
}

/** 读取已验证账号的私人房屋，拒绝不同的房屋或不完整的响应。
 * @param session - 独占账号会话。
 * @param expectedRoom - 当前提交对应的既有私人房屋。
 * @param transport - HTTP 客户端。
 */
async function readOwnedHouse(session, expectedRoom, transport) {
  if (!identifier.test(session?.userId) || typeof session.authorization !== 'string'
    || !/^Bearer \S+$/i.test(session.authorization)) throw new Error('准备测试私人房间缺少有效账号会话');
  const { result: house, status } = await request(session, `/v10/house/user/${session.userId}`, 'PUT', undefined,
    'prepare-room-house', transport);
  if (!house || !identifier.test(house.house_id) || house.user_id !== session.userId
    || (expectedRoom && house.house_id !== expectedRoom.houseId)) {
    throw requestFailure('prepare-room-house', 'invalid-response', status);
  }
  return house.house_id;
}

/** 读取当前房屋的真实房间列表。
 * @param session - 独占账号会话。
 * @param body - 已确认归属的私人房屋请求正文。
 * @param operation - 固定房间列表检查步骤。
 * @param transport - HTTP 客户端。
 */
async function readRoomList(session, body, operation, transport) {
  const { result: rooms, status } = await request(session, '/v2/building/rooms', 'PUT', body, operation, transport);
  if (!Array.isArray(rooms)) throw requestFailure(operation, 'invalid-response', status);
  return { rooms, status };
}

/** 在删除前复查精确 UUID、归属、空闲状态及本次玩法。
 * @param session - 独占账号会话。
 * @param houseId - 已验证的私人房屋。
 * @param roomId - 列表中唯一候选房间。
 * @param expectedRoom - 对本次建房的额外限制。
 * @param transport - HTTP 客户端。
 */
async function verifyRoom(session, houseId, roomId, expectedRoom, transport) {
  const { result: current, status } = await request(session, `/v1/room/${roomId}`, 'GET', undefined,
    'prepare-room-inspect', transport);
  if (current?.room_id !== roomId || !recoverable(current, session, houseId)
    || !matchesExpectedRoom(current, expectedRoom)) {
    throw requestFailure('prepare-room-inspect', 'invalid-response', status);
  }
}

/**
 * 在账号锁内恢复空闲测试房间；未知数据只报错，不删除，普通用例仍由自己的收尾负责清理。
 * @param session - 金币准备完成后返回的已验证账号会话。
 * @param options - 提交前仅核对空房，或提交后限定同一私人房屋、游戏与名称。
 * @param transport - 默认使用真实 staging HTTP 客户端。
 */
export async function prepareTestAccountRooms(session, options = {}, transport = fetch) {
  const houseId = await readOwnedHouse(session, options.expectedRoom, transport);
  const body = { building_ids: [houseId] };
  const { rooms, status } = await readRoomList(session, body, 'prepare-room-list', transport);
  if (rooms.length === 0) return houseId;
  if (options.requireEmpty || rooms.length !== 1 || !recoverable(rooms[0], session, houseId, true)
    || !matchesExpectedRoom(rooms[0], options.expectedRoom)) {
    throw requestFailure('prepare-room-list', 'invalid-response', status);
  }
  const roomId = rooms[0].room_id;
  await verifyRoom(session, houseId, roomId, options.expectedRoom, transport);
  await request(session, `/v1/room/${roomId}`, 'DELETE', undefined, 'prepare-room-delete', transport);
  const remaining = await readRoomList(session, body, 'prepare-room-verify', transport);
  if (remaining.rooms.length !== 0) throw requestFailure('prepare-room-verify', 'invalid-response', remaining.status);
  console.error(`已恢复本账号的空闲测试房间：${roomId}`);
  return houseId;
}
