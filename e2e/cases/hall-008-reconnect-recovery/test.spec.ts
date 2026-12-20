import type { Page } from '@playwright/test';
import { test as accountTest, expect } from '../_shared/read-account-fixture';
import type { Mitmproxy } from '../../helpers/mitmproxy-client';
import { withMitmproxy } from '../../helpers/mitmproxy-session';
import { openHall } from '../_shared/page';

const roomId = 'reconnect-local-fixture-7452';
const roomType = 'texas_holdem';
const storageKeys = { room: 'not.quit.room.id.key', type: 'not.quit.room.type.key' };
const test = accountTest.extend<{ reconnectProxy: Mitmproxy }>({
  /** 为本例启动隔离代理，结束时清理进程和证书。
   * @param root0 - 当前空的 fixture 依赖。
   * @param use - 当前用例代理回调。 */
  reconnectProxy: async ({}, use) => {
    await withMitmproxy(/** 当前隔离代理仅供本例使用。
     * @param proxy - 当前代理客户端。 */ async proxy => { await use(proxy); });
  },
  /** 登录前配置浏览器代理，其他业务接口保持透传。
   * @param root0 - 当前用例代理依赖。
   * @param use - 浏览器代理配置回调。 */
  proxy: async ({ reconnectProxy }, use) => { await use({ server: reconnectProxy.server, bypass: '<-loopback>' }); },
  ignoreHTTPSErrors: true,
});

/** 恢复曾进入牌局的本地前置状态，不创建服务端牌局。
 * @param page - 当前已登录的浏览器页面。 */
async function seedUnfinishedRoom(page: Page): Promise<void> {
  await page.evaluate(/** 写入未退出房间的本地记录。
   * @param root0 - 本地缓存键和测试房间信息。 */ ({ keys, id, type }) => {
    localStorage.setItem(keys.room, id);
    localStorage.setItem(keys.type, type);
  }, { keys: storageKeys, id: roomId, type: roomType });
}

/** 读取本地两个恢复键，供检查清理与重试。
 * @param page - 当前已登录的浏览器页面。 */
async function readUnfinishedRoom(page: Page): Promise<Array<string | null>> {
  return page.evaluate(/** 只读取两个恢复键，不读取登录凭据。
   * @param keys - 待读取的两个本地键。 */ keys => [localStorage.getItem(keys.room), localStorage.getItem(keys.type)], storageKeys);
}

test('HALL-008：恢复失败保留牌局记录，再次恢复显示重连提示', /** 验证临时查询失败、恢复成功与关闭房间。
 * @param root0 - 当前页面与独立只读登录账号。 */ async ({ page, signedInAccount, reconnectProxy }) => {
  test.setTimeout(180_000);
  expect(signedInAccount.userId).toBeTruthy();
  let failureLogged = false;
  page.on('console', /** 只记录恢复方法捕获失败的固定前缀，不保存请求详情。
   * @param message - 浏览器控制台事件。 */ message => {
    if (message.text().startsWith('showPopup error ##')) failureLogged = true;
  });
  await test.step('临时查询失败后仍保留未退出房间信息', /** 模拟正常启动中的断线响应。 */ async () => {
    await reconnectProxy.inject('room-reconnect-failure');
    await seedUnfinishedRoom(page);
    await openHall(page);
    await expect.poll(/** 等待恢复查询实际发出且失败已处理。 */ async () => ({ hasRequest: (await reconnectProxy.status()).interceptedRequests > 0, failureLogged }), { timeout: 90_000 }).toEqual({ hasRequest: true, failureLogged: true });
    expect(await readUnfinishedRoom(page)).toEqual([roomId, roomType]);
  });
  await test.step('重新进入大厅后出现可操作的重连提示', /** 恢复成功应消耗旧记录，取消不进入牌局。 */ async () => {
    await reconnectProxy.inject('room-reconnect-opening');
    await openHall(page);
    const popup = page.getByTestId('hall-reconnect-game-popup').filter({ visible: true });
    await expect(popup).toHaveCount(1, { timeout: 60_000 });
    await expect(popup.getByTestId('pop-up-title-text')).toHaveText('您还有未完成的游戏');
    await expect(popup.getByTestId('confirm-button')).toHaveCount(1);
    await expect(popup.getByTestId('confirm-button')).toBeVisible();
    expect((await reconnectProxy.status()).interceptedRequests).toBeGreaterThan(0);
    expect(await readUnfinishedRoom(page)).toEqual([null, null]);
    await expect(popup.getByTestId('cancel-button')).toHaveCount(1);
    await popup.getByTestId('cancel-button').click();
    await expect(popup).toHaveCount(0);
  });
  await test.step('关闭的房间记录被消费且不会出现重连提示', /** 模拟房间已关闭，保留正常清理逻辑。 */ async () => {
    await reconnectProxy.inject('room-reconnect-closed');
    await seedUnfinishedRoom(page);
    await openHall(page);
    await expect.poll(/** 等待关闭房间的本地记录被清理。 */ () => readUnfinishedRoom(page), { timeout: 60_000 }).toEqual([null, null]);
    expect((await reconnectProxy.status()).interceptedRequests).toBeGreaterThan(0);
    await expect(page.getByTestId('hall-reconnect-game-popup')).not.toBeVisible();
  });
});
