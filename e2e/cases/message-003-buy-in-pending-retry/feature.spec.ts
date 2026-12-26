/** 验证带入消息完整错误、重试反馈、分页紧凑提示及原数据保留。 */
import type { Locator, Page } from '@playwright/test';
import type { Mitmproxy } from '../../helpers/mitmproxy-client';
import { scrollToItem } from '../../interactions/gestures';
import { clickAfterSignInNotices } from '../_shared/sign-in-notices';
import { expect, test } from './proxy-fixture';

type PaginationStatus = { held: number; cursors: (string | null)[] };
const nextCursor = 'interaction-page-2';

/** 从真实消息入口打开带入消息，保留原有账号与通知处理。
 * @param page - 已登录页面。
 * @param prepare - 进入带入列表前设置该例的网络条件。
 */
async function openBuyInMessages(page: Page, prepare: () => Promise<void>) {
  await clickAfterSignInNotices(page, 'message-tab');
  await prepare();
  await page.getByTestId('message-notification-item-buy-in').click();
  return page.getByTestId('game-buy-in-application-list-screen');
}

/** 只匹配当前页签，排除切换后仍挂载的不可访问页面。
 * @param screen - 带入消息主页面。
 * @param testId - 当前页签的目标元素。
 */
function tabElement(screen: Locator, testId: string) {
  return screen.locator(`[data-testid="${testId}"]:not([aria-hidden="true"] *)`);
}

/** 切换本账号限定的带入申请代理阶段。
 * @param proxy - 本例独占的代理。
 * @param userId - 实际登录账号。
 * @param phase - 初始失败、等待手动释放、分页失败或成功。
 */
async function setPhase(proxy: Mitmproxy, userId: string, phase: string) {
  await proxy.command('fixtures/select', { name: 'pagination', phase, userId });
}

test('MESSAGE-003：两页签首次失败显示完整错误并在重试后恢复', /**
 * 验证挂起期间阻止再次重试、重复失败恢复按钮及成功空态。
 * @param fixtures - 登录页面及代理。
 */ async ({ page, isMobile, signedInAccount, buyInProxy }) => {
  test.setTimeout(180_000);
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  const userId = signedInAccount.userId;
  const screen = await openBuyInMessages(page, /** 只在申请入口前启用失败。 */ () =>
    setPhase(buyInProxy, userId, 'initial-failure'));
  const full = tabElement(screen, 'buy-in-load-error-full');
  const retry = full.getByTestId('buy-in-load-retry-button');
  await expect(full.getByTestId('buy-in-load-error-message')).toHaveText('消息加载失败');
  await expect(full.getByTestId('buy-in-load-error-message')).toBeInViewport();
  await expect(full.getByText('请检查网络连接后重试')).toBeInViewport();
  await expect(retry).toBeInViewport();
  await expect(tabElement(screen, 'empty-page-text')).toHaveCount(0);

  await screen.getByTestId('buy-in-processed-tab').click();
  await expect(full.getByTestId('buy-in-load-error-message')).toHaveText('消息加载失败');
  await expect(full.getByText('请检查网络连接后重试')).toBeInViewport();

  await setPhase(buyInProxy, userId, 'hold');
  await retry.click();
  await expect(full.getByTestId('buy-in-load-retry-spinner')).toBeInViewport();
  await expect(retry).toBeDisabled();
  await expect.poll(/** 等待代理捕获首个重试。 */ async () =>
    (await buyInProxy.command<PaginationStatus>('fixtures/status')).held).toBe(1);
  // 强制发送真实指针输入，验证按钮禁用期间不会触发第二次请求。
  await retry.click({ force: true });
  expect((await buyInProxy.command<PaginationStatus>('fixtures/status')).held).toBe(1);
  await setPhase(buyInProxy, userId, 'initial-failure');
  await expect(retry).toBeEnabled();

  await screen.getByTestId('buy-in-pending-tab').click();
  await setPhase(buyInProxy, userId, 'ready');
  await retry.click();
  await expect(full).toHaveCount(0);
  await expect(tabElement(screen, 'empty-page-text')).toHaveText('牌局消息已经全部处理');
});

test('MESSAGE-003：分页失败保留首页并按同一游标重试追加', /**
 * 用真实触底手势检查紧凑提示，重复加载必须保留首页和分页游标。
 * @param fixtures - 登录页面、浏览器输入类型及代理。
 */ async ({ page, isMobile, signedInAccount, buyInProxy }) => {
  test.setTimeout(180_000);
  const userId = signedInAccount.userId;
  const screen = await openBuyInMessages(page, /** 启用分页请求失败夹具。 */ () =>
    setPhase(buyInProxy, userId, 'next-page-failure'));
  await screen.getByTestId('buy-in-processed-tab').click();
  const list = tabElement(screen, 'game-buy-in-application-list');
  const initialItem = list.getByText('滚动玩家1', { exact: true });
  const lastItem = list.getByText('滚动玩家15', { exact: true });
  const compact = tabElement(screen, 'buy-in-load-error-compact');
  await expect(initialItem).toBeInViewport();
  await scrollToItem(page, list, list.getByText('滚动玩家12', { exact: true }), isMobile);
  await expect(compact).toBeInViewport();
  await expect(initialItem).toHaveCount(1);
  await expect(lastItem).toHaveCount(0);
  const failedCursors = (await buyInProxy.command<PaginationStatus>('fixtures/status')).cursors;
  expect(failedCursors.at(-1)).toBe(nextCursor);

  await setPhase(buyInProxy, userId, 'ready');
  await compact.getByTestId('buy-in-load-retry-button').click();
  await expect(compact).toHaveCount(0);
  await scrollToItem(page, list, lastItem, isMobile);
  await expect(initialItem).toHaveCount(1);
  await expect(lastItem).toHaveCount(1);
  expect((await buyInProxy.command<PaginationStatus>('fixtures/status')).cursors).toEqual([...failedCursors, nextCursor]);
});
