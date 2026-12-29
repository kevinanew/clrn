/** 验证真实短牌开房表单的窄屏规则可读性。 */
import { expect, test } from '../_shared/read-account-fixture';
import { openHall, unique } from '../_shared/page';

test.use({ viewport: { width: 390, height: 844 }, locale: 'pt-BR' });

test('葡语短牌规则完整显示且可选择', /**
 * 在真实 H5 固定版本中检查三条规则的可见文字和第三项的选择状态。
 * @param fixtures - 已有只读账号与页面。
 */ async ({ page, signedInAccount }) => {
  expect(signedInAccount.userId).toBeTruthy();
  await page.evaluate(/** 使用原复现所用的葡萄牙语资源。 */ () => {
    localStorage.setItem('app.language.code.key', 'pt');
  });
  await openHall(page);
  await (await unique(page, 'private-room-tab')).click();
  await (await unique(page, 'create-game-button')).click();
  await (await unique(page, 'game-type-button-texas_six_plus')).click();
  await expect(await unique(page, 'six-plus-rule-title-text')).toBeVisible();

  const label = await unique(page, 'six-plus-rule-item-label-2');
  await expect(label).toHaveText('O tipo de carta é o mesmo que o padrão do Texas Holdem');
  const bounds = await label.evaluate(/**
   * 使用实际文字边界比较最近裁切容器和视口的可见范围。
   * @param element - 真实短牌规则标签。
   */ async (element) => {
    await document.fonts.ready;
    const text = document.createRange();
    text.selectNodeContents(element);
    let visibleRight = document.documentElement.clientWidth;
    for (let parent: Element | null = element; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowX !== 'visible') {
        visibleRight = Math.min(visibleRight, parent.getBoundingClientRect().left + parent.clientLeft + parent.clientWidth);
      }
    }
    return { textRight: text.getBoundingClientRect().right, visibleRight };
  });
  expect(bounds.textRight).toBeLessThanOrEqual(bounds.visibleRight + 1);

  const first = await unique(page, 'six-plus-rule-item-0');
  const third = await unique(page, 'six-plus-rule-item-2');
  await first.click();
  const inactiveIcon = await third.locator('img').getAttribute('src');
  expect(inactiveIcon).toBeTruthy();
  await third.click();
  await expect(third.locator('img')).not.toHaveAttribute('src', inactiveIcon as string);
});
