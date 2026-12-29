/** 为业务静态截图准备用户已关闭外置书签卡片的桌面状态。 */
import type { Page } from '@playwright/test';
import type { ViewportLabel } from '../../scenarioTypes';

/**
 * 用真实关闭操作移除卡片，再让业务场景继续导航。
 * @param page - 已完成初始化的视觉比较页面。
 * @param viewport - 场景声明的设备类型。
 */
export async function dismissDesktopBookmarkForBusinessSnapshot(page: Page, viewport: ViewportLabel): Promise<void> {
  if (viewport !== 'desktop') return;
  const card = page.getByTestId('desktop-bookmark-card');
  if (!(await card.isVisible())) return;
  await card.getByTestId('desktop-bookmark-close').click();
  await card.waitFor({ state: 'detached' });
}
