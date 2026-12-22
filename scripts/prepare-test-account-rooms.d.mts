type AccountSession = { userId: string; authorization: string };
type RoomOptions = {
  requireEmpty?: boolean;
  expectedRoom?: { houseId: string; gameType: 'texas_holdem' | 'zhajinhua' };
};
export function prepareTestAccountRooms(session: AccountSession, options?: RoomOptions,
  transport?: typeof fetch): Promise<string>;
