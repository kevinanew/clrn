/** 复现游客大厅首屏的安装提示遮挡拼三张快速开始入口。 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../helpers/diagnostic-test';
import { openHall, unique } from '../_shared/page';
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
  await expect(label).toHaveCount(1);
  await expect(label).toBeInViewport();
  const hit = await label.evaluate(
    /** 按标签中心位置取浏览器层叠后的第一个命中元素。
     * @param element - 快速开始标签的 DOM 元素。 */
    (element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const target = document.elementFromPoint(left + width / 2, top + height / 2);
      if (!target) return { testId: null, reachedQuickStart: false };
      return {
        testId: target.closest('[data-testid]')?.getAttribute('data-testid'),
        reachedQuickStart: Boolean(target.closest('[data-testid="quick-start-match-game"]')),
      };
    },
  );
  expect(hit.reachedQuickStart, `拼三张快速开始中心实际命中 ${hit.testId}`).toBe(true);
}

/**
 * 在指定视口打开未登录大厅并校验本轮指定的构建。
 * @param page - 全新移动浏览器上下文的页面。
 * @param height - 移动浏览器内容区高度。
 */
async function openGuestHall(page: Page, height: number): Promise<void> {
  await page.setViewportSize({ width: 390, height });
  await openHall(page);
  await expect(await unique(page, 'hall-auth-state-signed-out')).toBeVisible();
  if (environment.expectedBuildSha) {
    await expectBuildVersion(page, environment.stagingUrl);
  }
}

test.describe('HALL-006：游客大厅安装提示不遮挡拼三张快速开始', /** 仅在移动浏览器运行安装提示回归。 */ () => {
  test.skip(
    /** 桌面浏览器不会显示安装提示。
     * @param fixtures - Playwright 当前项目的设备选项。 */
    ({ isMobile }) => !isMobile,
    '安装提示仅用于移动浏览器',
  );

  for (const height of [664, 844]) {
    test(
      `390×${height} 首屏安装提示和拼三张快速开始均可用`,
      /** 从独立的移动会话检查首屏安装提示及快速开始。
       * @param fixtures - Playwright 提供的独立测试页面。 */
      async ({ page }) => {
        await test.step('打开未滚动的游客大厅', /** 在本轮视口和构建准备游客大厅。 */ async () => {
          await openGuestHall(page, height);
        });
        await test.step('安装提示仍可见，快速开始中心可点击', /** 使用浏览器命中检测验证两个首屏控件。 */ async () => {
          await expect(await unique(page, 'add-to-home-open-button')).toBeInViewport();
          await expectQuickStartHit(quickStartLabel(page));
        });
      },
    );
  }
});
