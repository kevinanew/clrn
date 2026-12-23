import { type Page } from '@playwright/test';
import { createPrivateHoldem, readCreatedRoom, expectCreatedRoom } from '../_shared/created-resource';
import { test, expect } from '../_shared/creation-account-fixture';
import { createSecondAccount, type SecondAccount } from '../_shared/second-account';
import { unique } from '../_shared/page';
import { clickWithBackgroundClubNotice } from '../_shared/navigation';
import { readDiamondBalance } from '../_shared/provision';
import { readTestApiToken, setCreationDiamondBalance } from '../_shared/test-wallet';
import { type Session } from '../_shared/auth';
import { expectSettled } from './settlement';

const settlement = 'texas-holdem-game-settlement-marker';

test('两个真实账号同桌入座并完成一手德州', { tag: '@creates-data' }, /** 验证真实双玩家业务。
 * @param fixtures - 当前测试夹具。 */ async ({ page, browser, newAccount }) => {
  test.setTimeout(300_000);
  const name = `E2E私局${Date.now().toString(36)}`;
  const before = await readDiamondBalance(page, newAccount);
  const room: { id?: string; cleanupUrl?: string } = {};
  let guest: SecondAccount | undefined;

  try {
    const number = await test.step('房主创建真实私人牌局并保留桌面', /** 创建唯一房间。 */ async () => {
      const houseNumber = await createRoom(page, name, room);
      await expectWaiting(page, name);
      return houseNumber;
    });
    guest = await createSecondAccount(browser, page.viewportSize(), test.info().project.name === 'mobile');
    expect(guest.userId).not.toBe(newAccount.userId);
    const joining = guest;
    await test.step('第二账号加入同一牌桌', /** 验证双方实际进入桌面。 */ async () => {
      await joinRoom(joining.page, number);
      await Promise.all([expectWaiting(page, name), expectWaiting(joining.page, name)]);
    });
    await test.step('双方分别完成真实带入并观察对手', /** 验证两个真实账号均已入座。 */ async () => {
      await seat(page, room.id!);
      await seat(joining.page, room.id!, page);
      await Promise.all([expectPlayers(page, newAccount.userId, joining.userId),
        expectPlayers(joining.page, joining.userId, newAccount.userId)]);
      await capture(page, joining.page, 'both-seated');
    });
    await test.step('房主开始计时，实际操作并观察首手结算', /** 验证完成一手真实游戏。 */ async () => {
      const game = await finishHand(page, joining.page, room.id!);
      const actor = game.hostActed ? newAccount.userId : joining.userId;
      const origin = new URL(room.cleanupUrl!).origin;
      await Promise.all([expectSettled(page, newAccount, joining.userId, origin, game.id, actor),
        expectSettled(joining.page, joining, newAccount.userId, origin, game.id, actor)]);
      await capture(page, joining.page, 'settlement-confirmed');
    });
  } finally {
    try { await guest?.context.close(); }
    finally { await cleanup(page, newAccount, room.cleanupUrl, before); }
  }
});

/** 创建真实房间并在任何后续断言前记下本轮清理地址。
 * @param page - 房主页面。
 * @param name - 本轮唯一房名。
 * @param room - 保存响应中的真实房间标识。 */
async function createRoom(page: Page, name: string, room: { id?: string; cleanupUrl?: string }) {
  await clickWithBackgroundClubNotice(page, 'private-room-tab', 3);
  const text = await (await unique(page, 'copy-house-number-button')).innerText();
  const number = text.match(/\d{9}/)?.[0];
  expect(number).toMatch(/^\d{9}$/);
  const response = await createPrivateHoldem(page, name, enableAudit);
  const body = await readCreatedRoom(response, /** 记录准确房间。
   * @param created - 创建的房间。 */ created => Object.assign(room, created));
  expectCreatedRoom(response, body, room.id);
  return number!;
}

/** 明确开启带入审核，访客必须经过房主真实批准。
 * @param page - 建房设置页面。 */
async function enableAudit(page: Page) {
  const audit = (await unique(page, 'audit-buy-in-switch')).getByRole('switch');
  if (!(await audit.isChecked())) await audit.click();
  await expect(audit).toBeChecked();
}

/** 输入真实房号。
 * @param page - 加入者页面。
 * @param number - 房主的九位房号。 */
async function joinRoom(page: Page, number: string) {
  await (await unique(page, 'private-room-tab')).click();
  const pin = await unique(page, 'personal-room-smooth-pin-code-input');
  const input = pin.locator('input').or(page.locator('input[data-testid="personal-room-smooth-pin-code-input"]')).filter({ visible: true });
  await expect(input).toHaveCount(1);
  await input.fill(number);
  await (await unique(page, 'join-game-button')).click();
}

/** 验证未开始的牌桌。
 * @param page - 当前玩家页面。
 * @param name - 本轮唯一房名。 */
async function expectWaiting(page: Page, name: string) {
  await expect(page.getByTestId('run-game-view')).toBeVisible({ timeout: 60_000 });
  await expect(await unique(page, 'texas-holdem-room-name-text')).toHaveText(name);
  await expect(await unique(page, 'texas-holdem-room-type-text')).toHaveText('私人房间');
  await expect(await unique(page, 'countdown-text')).toHaveText('等待开始');
  await expect(page.getByTestId(settlement)).toHaveCount(0);
}

/** 真实带入且确认自身可用筹码。
 * @param page - 当前玩家页面。
 * @param id - 当前房间 UUID。
 * @param approver - 加入者带入时负责审批的房主页面。 */
async function seat(page: Page, id: string, approver?: Page) {
  await expect(page.getByTestId('texas-holdem-self-seated-marker')).toHaveCount(0);
  await Promise.all([
    page.waitForEvent('console', { predicate: /** 预留通过真实 Centrifuge RPC 发起。
     * @param message - 页面 RPC 日志。 */ message => message.text().includes(`rpc PUT /v10/texas_holdem/room/${id}/sit`) }),
    page.getByTestId('in-game-container-seat').filter({ visible: true }).first().click(),
  ]);
  const confirm = await unique(page, 'buy-in-confirm-button');
  const [response] = await Promise.all([
    page.waitForResponse(/** 匹配本轮实际带入接口。
     * @param received - 真实响应。 */ received => received.request().method() === 'POST'
      && new URL(received.url()).pathname === `/v10/texas_holdem/room/${id}/buy_in/apply`),
    confirm.click(),
  ]);
  expect(response.ok()).toBeTruthy();
  expect((await response.json()).ok).toBe(true);
  if (approver) await (await unique(approver, 'buy-in-review-approve')).click();
  await expect(page.getByTestId('texas-holdem-self-seated-marker')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('text-holdem-own-balance-text')).toHaveText(/^[1-9]\d*(?:\.\d+)?$/);
  await expect(page.getByTestId('texas-holdem-buy-in-popup-visible-marker')).toHaveCount(0);
}

/** 双方的真实用户 ID 必须同时出现在牌桌。
 * @param page - 当前玩家页面。
 * @param own - 本人 ID。
 * @param other - 对手 ID。 */
async function expectPlayers(page: Page, own: string, other: string) {
  for (const id of [own, other]) await expect(page.getByTestId(`texas-holdem-player-container-${id}`)).toBeVisible();
  await expect(page.getByTestId('texas-holdem-self-seated-marker')).toBeVisible();
}

/** 通过首位玩家真实弃牌结束单挑首手，并等待双方下一手就绪。
 * @param host - 房主页面。
 * @param guest - 加入者页面。
 * @param roomId - 真实房间 UUID。 */
async function finishHand(host: Page, guest: Page, roomId: string) {
  await (await unique(host, 'texas-holdem-start-room-timer-button')).click();
  const hostFold = host.getByTestId('texas-holdem-operation-button-fold').filter({ visible: true });
  const guestFold = guest.getByTestId('texas-holdem-operation-button-fold').filter({ visible: true });
  const actor = await Promise.any([
    hostFold.waitFor({ state: 'visible', timeout: 60_000 }).then(/** 第一个真实行动者。 */ () => ({ page: host, button: hostFold })),
    guestFold.waitFor({ state: 'visible', timeout: 60_000 }).then(/** 第一个真实行动者。 */ () => ({ page: guest, button: guestFold })),
  ]);
  await capture(host, guest, 'first-hand');
  const prefix = `rpc PUT /v10/texas_holdem/room/${roomId}/game/`;
  const [message] = await Promise.all([
    actor.page.waitForEvent('console', { predicate: /** 真实弃牌 RPC。
     * @param log - 页面实际日志。 */ log => log.text().includes(prefix) && log.text().includes('/fold ') }),
    actor.button.click(),
  ]);
  const id = message.text().split(prefix)[1].split('/fold')[0];
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  await Promise.all([readyForNextHand(host, prefix), readyForNextHand(guest, prefix)]);
  return { id, hostActed: actor.page === host };
}

/** 等待当前玩家结束本手后重新向服务器发出就绪请求。
 * @param page - 当前玩家页面。
 * @param prefix - 本轮准确房间的 RPC 路径。 */
async function readyForNextHand(page: Page, prefix: string) {
  await page.waitForEvent('console', { timeout: 30_000, predicate: /** 下一手真实就绪请求。
   * @param log - 页面实际日志。 */ log => log.text().includes(`${prefix}00000000-0000-0000-0000-000000000000/player/ready`) });
}

/** 保存实际双端屏幕以供核查。
 * @param host - 房主页面。
 * @param guest - 加入者页面。
 * @param label - 当前业务步骤。 */
async function capture(host: Page, guest: Page, label: string) {
  const info = test.info();
  await Promise.all([host.screenshot({ path: info.outputPath(`${label}-host.png`) }),
    guest.screenshot({ path: info.outputPath(`${label}-guest.png`) })]);
}

/** 清理仅本次房间并恢复可复用账号的创建余额。
 * @param page - 房主页面。
 * @param account - 已验证的房主会话。
 * @param url - 创建响应捕获的清理地址。
 * @param before - 创建前钻石。 */
async function cleanup(page: Page, account: Session, url: string | undefined, before: number) {
  try {
    if (url) {
      const response = await page.request.delete(url, { headers: { Authorization: account.authorization }, timeout: 15_000 });
      try {
        expect(response.ok()).toBeTruthy();
        expect((await response.json()).ok).toBe(true);
      } finally { await response.dispose(); }
    }
  } finally {
    await setCreationDiamondBalance(account, await readTestApiToken());
    await expect.poll(/** 回读真实钱包。 */ () => readDiamondBalance(page, account)).toBe(before);
  }
}
