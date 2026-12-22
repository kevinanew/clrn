import type { Page } from '@playwright/test';
import { expect, test } from '../_shared/read-account-fixture';
import { openHall, prepareContext, unique } from '../_shared/page';
import { test as guestTest } from '../../helpers/diagnostic-test';
import { goBack } from '../_shared/navigation';

/**
 * 从大厅打开设置项，使用可见元素避免点到历史页面。
 * @param page - 执行操作的 Playwright 页面。
 * @param id - 目标控件的测试标记。
 */
async function openSetting(page: Page, id: string) {
  const list = await unique(page, 'settings-list');
  await list.hover();
  for (let n = 0; n < 12 && !(await page.getByTestId(id).count()); n++) {
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(150); // 让虚拟列表处理真实滚轮事件并挂载下一段。
  }
  await (await unique(page, id)).click();
}

test('SETTINGS-004：客服、常见问题与各平台下载帮助浏览', /** 验证SETTINGS-004：客服、常见问题与各平台下载帮助浏览。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, signedInAccount }) => {
  test.setTimeout(180_000);
  await test.step('登录并打开我的', /** 执行登录并打开我的。 */ async () => {
    expect(signedInAccount.userId).toBeTruthy();
    await (await unique(page, 'settings-tab')).click();
  });
  await test.step('从联系客服进入常见问题，并查看分享图文说明', /** 执行从联系客服进入常见问题，并查看分享图文说明。 */ async () => {
    await openSetting(page, 'contact-us');
    await expect(await unique(page, 'online-service-button')).toHaveText('在线客服');
    await expect(page.getByTestId('feedback-button')).toHaveCount(0);
    await (await unique(page, 'faq-button')).click();
    await expect(await unique(page, 'faq-screen')).toContainText('如何创建自己的牌局？');
    await expect(await unique(page, 'faq-item-share_laiwan')).toHaveText('分享『来玩』');
    await (await unique(page, 'faq-item-share_laiwan')).click();
    await expect(await unique(page, 'faq-detail-scroll-view')).toBeVisible();
    await expect(await unique(page, 'faq-detail-image')).toBeVisible();
    await goBack(page);
    await expect(await unique(page, 'faq-item-share_laiwan')).toHaveText('分享『来玩』');
    await goBack(page);
    await expect(await unique(page, 'online-service-button')).toHaveText('在线客服');
    await goBack(page);
  });
  await test.step('浏览苹果下载帮助后返回平台列表', /** 执行浏览苹果下载帮助后返回平台列表。 */ async () => {
    await openSetting(page, 'download-help');
    await expect(await unique(page, 'download-help-list')).toContainText('苹果下载帮助');
    await (await unique(page, 'apple-button')).click();
    await expect(await unique(page, 'apple_id_site_button')).toHaveText('https://appleid.apple.com/');
    await expect(await unique(page, 'h5_link1_button')).toBeVisible();
    await goBack(page);
    await expect(await unique(page, 'download-help-list')).toContainText('安卓下载帮助');
  });
  for (const [button, screen, content] of [
    ['android-button', 'download-android-help-view', '在安卓手机上找到Play商店'],
    ['h5-button', 'h5-version-help-view', '链接在任何电脑、手机、平板上都可以使用'],
    ['official_website-button', 'download-official-website-help-view', '找到本地下载按钮'],
  ]) {
    await test.step(`浏览${button}说明并返回`, /** 执行浏览$\{button\}说明并返回。 */ async () => {
      await (await unique(page, button)).click();
      await expect(await unique(page, screen)).toContainText(content);
      await goBack(page);
      await expect(await unique(page, button)).toBeVisible();
    });
  }
});


/**
 * 使用真实 Tab 键定位帮助菜单入口，避免直接修改浏览器焦点。
 * @param page - 执行浏览器键盘操作的页面。
 * @param id - 帮助菜单入口标识。
 */
async function tabToHelpOption(page: Page, id: string) {
  const option = await unique(page, id);
  for (let count = 0; count < 30; count++) {
    if (await option.evaluate(/** 检查当前浏览器实际焦点是否为目标入口。
     * @param element - 目标菜单元素。 */ element => document.activeElement === element)) return option;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab 未能聚焦 ${id}`);
}

for (const [button, destination] of [
  ['apple-button', 'apple_id_site_button'],
  ['android-button', 'download-android-help-view'],
  ['h5-button', 'h5-version-help-view'],
  ['official_website-button', 'download-official-website-help-view'],
]) {
  guestTest(`SETTINGS-004：游客键盘激活下载帮助入口 ${button}`, /** 验证实际 Tab、空格与回车可打开各平台帮助内容。
   * @param root0 - 当前调用提供的页面及浏览器上下文。 */ async ({ page, context }) => {
    await prepareContext(context);
    await openHall(page);
    await (await unique(page, 'settings-tab')).click();
    await openSetting(page, 'download-help');
    for (const key of ['Space', 'Enter']) {
      const option = await tabToHelpOption(page, button);
      const role = await option.getAttribute('role');
      await page.keyboard.press(key);
      await expect(page.getByTestId(destination).filter({ visible: true })).toBeVisible();
      expect(role).toBe('button');
      await goBack(page);
      await expect(await unique(page, 'download-help-list')).toBeVisible();
    }
  });
}
