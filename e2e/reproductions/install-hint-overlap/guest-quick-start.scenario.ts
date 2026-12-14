/** 复现游客大厅首屏的安装提示遮挡拼三张快速开始入口。 */
import { expect, type Locator, type Page, test } from '@playwright/test';
import { openHall } from '../../cases/_shared/page';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';

/**
 * 根据同一卡片的游戏名称选择拼三张快速开始标签。
 * @param page - 已进入游客大厅的测试页面。
 */
function quickStartLabel(page: Page): Locator {
  const gameName = page.locator(':scope > div > div > [data-testid="matching-title-game-name"]', {
    hasText: '拼三张',
  });
  const quickStart = page.locator(':scope > [data-testid="quick-start-match-game"]');
  const card = page.locator('div').filter({ has: gameName }).filter({ has: quickStart });
  return card.getByTestId('matching-title-play-now-text').filter({ visible: true });
}

/**
 * 以真实屏幕命中结果检查首屏按钮，保留遮挡元素标记供定位。
 * @param label - 拼三张快速开始标签。
 */
async function expectQuickStartHit(label: Locator): Promise<void> {
  await expect(label).toBeInViewport();
  const hit = await label.evaluate(
    /** 按标签中心位置取浏览器层叠后的第一个命中元素。
     * @param element - 快速开始标签的 DOM 元素。 */
    (element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const target = document.elementFromPoint(left + width / 2, top + height / 2);
      return {
        testId: target?.closest('[data-testid]')?.getAttribute('data-testid'),
        reachedQuickStart: Boolean(target?.closest('[data-testid="quick-start-match-game"]')),
      };
    },
  );
  expect(hit.reachedQuickStart, `拼三张快速开始中心实际命中 ${hit.testId}`).toBe(true);
}

for (const height of [664, 844]) {
  test(
    `390×${height} 游客大厅首屏的拼三张快速开始可点击`,
    /** 在未滚动的游客大厅检查拼三张快速开始。
     * @param fixtures - Playwright 提供的独立测试页面。 */
    async ({ page }: { page: Page }) => {
      await page.setViewportSize({ width: 390, height });
      await openHall(page);
      await expect(page.getByTestId('hall-auth-state-signed-out')).toBeVisible();
      await expectBuildVersion(page, environment.stagingUrl);
      if (height === 844) {
        await expect(page.getByTestId('add-to-home-open-button')).toBeVisible();
      }
      await expectQuickStartHit(quickStartLabel(page));
    },
  );
}
