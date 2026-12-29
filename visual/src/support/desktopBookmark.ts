/** 为业务画面比较准备用户已关闭外置书签卡片的桌面状态。 */
import type { Locator, Page } from '@playwright/test';
import type { ViewportLabel } from '../../scenarioTypes';

/** 点击真实书签关闭按钮。
 * @param closeButton - 当前可见卡片的关闭按钮。 */
const clickCloseButton = (closeButton: Locator): Promise<void> => closeButton.click();

/**
 * 用真实关闭操作移除卡片，再让业务场景继续导航。
 * @param page - 已完成初始化的视觉比较页面。
 * @param viewport - 场景声明的设备类型。
 * @param activateClose - 关闭按钮的操作；默认点击，冻结时钟的场景可用键盘。
 */
export async function dismissDesktopBookmark(page: Page, viewport: ViewportLabel,
  activateClose = clickCloseButton): Promise<void> {
  if (viewport !== 'desktop') return;
  const card = page.getByTestId('desktop-bookmark-card');
  if (!(await card.isVisible())) return;
  await activateClose(card.getByTestId('desktop-bookmark-close'));
  await card.waitFor({ state: 'detached' });
}
