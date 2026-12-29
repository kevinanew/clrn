/** 复现俱乐部空态标题可见、实际内容仍在淡入的截图竞态。 */
import { expect, test } from '../src/support/diagnosticTest';
import { assertClubRoomsReady } from '../cases/club/roomsReadiness';

test('俱乐部牌局空态在淡入结束后才能截图',
  /**
   * 重建应用的 Moti 包装，逐步改变祖先透明度以验证截图门禁。
   * @param fixtures - Playwright 提供的隔离页面。
   */
  async ({ page }) => {
    await page.setContent(`
      <div data-testid="club-rooms-empty-view">
        <div id="fade" style="opacity: 0.1">
          <div><span data-testid="club-rooms-empty-title">暂无牌局</span></div>
          <span style="opacity: 0.7">创建或加入俱乐部</span>
        </div>
      </div>
    `);
    const title = page.getByTestId('club-rooms-empty-title');
    await expect(title).toBeVisible();
    await expect(title).toHaveCSS('opacity', '1');
    await expect(assertClubRoomsReady(page)).rejects.toThrow('俱乐部牌局空态必须完成淡入');
    await page.locator('#fade').evaluate(
      /**
       * 设置 Moti 淡入完成后的透明度。
       * @param fade - 模拟 MotiView 的内层节点。
       */
      fade => { fade.style.opacity = '1'; },
    );
    await assertClubRoomsReady(page);
  },
);
