/** 防止窄屏俱乐部详情截断客服入口。 */
import { test, expect } from '../_shared/read-account-fixture';
import { openHall, unique } from '../_shared/page';

test.use({ viewport: { width: 390, height: 844 }, locale: 'en-US' });

test('微信客服长标题在 390 像素视口中完整显示且可打开提示', /**
 * 验证真实公开测试俱乐部中的客服标签与点击反馈。
 * @param fixtures - 已有只读账号和真实 Staging 页面。
 */ async ({ page, signedInAccount }) => {
  expect(signedInAccount.userId).toBeTruthy();
  await page.evaluate(/** 为本例选择英文并保留现有登录态。 */ () => {
    localStorage.setItem('app.language.code.key', 'en');
  });
  await openHall(page);
  await expect(await unique(page, 'hall-screen')).toBeVisible();
  await (await unique(page, 'club-tab')).click();
  await (await unique(page, 'show-more-button')).click();
  await (await unique(page, 'popup-content-container')).getByTestId('search-club-button').click();
  const search = await unique(page, 'club-search-input');
  await search.fill('269438928');
  await search.press('Enter');

  const result = await unique(page, 'club-search-item-touchable');
  await expect(result.getByTestId('club-search-item-name')).toHaveText('testclub');
  await result.click();

  const title = await unique(page, 'club-profile-item-title-customer_service_wechat');
  await expect(title).toHaveText('Customer Service WeChat');
  await title.evaluate(/** 等待真实界面字体加载完成后再测量文本。 */ async () => {
    await document.fonts.ready;
  });
  const dimensions = await title.evaluate(/**
   * 读取布局尺寸，同时检查横向和竖向截断。
   * @param element - 真实客服标题 DOM 元素。
   */ element => ({
    visibleWidth: element.clientWidth,
    contentWidth: element.scrollWidth,
    visibleHeight: element.clientHeight,
    contentHeight: element.scrollHeight,
  }));
  expect(dimensions.contentWidth).toBeLessThanOrEqual(dimensions.visibleWidth);
  expect(dimensions.contentHeight).toBeLessThanOrEqual(dimensions.visibleHeight);
  await (await unique(page, 'club-profile-item-touchable-customer_service_wechat')).click();
  await expect(page.getByText('Wechat customer support is not set for club.', { exact: true })).toBeVisible();
});
