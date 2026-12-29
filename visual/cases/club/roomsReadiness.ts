/** 等俱乐部牌局空态淡入结束，再开始静态画面的比较。 */
import { expect, type Page } from '@playwright/test';

/**
 * 核对空态标题及其各层祖先的有效透明度，防止截到淡入中的牌局画面。
 * @param page - 已进入俱乐部牌局页的页面。
 */
export async function assertClubRoomsReady(page: Page): Promise<void> {
  const title = page.locator('[data-testid="club-rooms-empty-view"]:visible').last()
    .getByTestId('club-rooms-empty-title');
  await expect(title).toBeVisible();
  await expect.poll(
    /** 读取空态标题和祖先的实际透明度；MotiView 位于空态外框内部。 */
    () => title.evaluate(
      /**
       * CSS opacity 不继承，逐层读取才能判断用户实际看到的透明度。
       * @param element - 空态标题。
       */
      (element) => {
        let opacity = 1;
        for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
          opacity *= Number(getComputedStyle(ancestor).opacity);
        }
        return opacity;
      },
    ),
    { message: '俱乐部牌局空态必须完成淡入' },
  ).toBe(1);
}
