/** 验证现有移动 H5 安装入口和设备对应的安装指南。 */
import { devices, type Page } from '@playwright/test';
import { expect, test } from '../../helpers/diagnostic-test';
import { openHall, prepareContext, unique } from '../_shared/page';

/**
 * 打开游客大厅，模拟浏览器未提供原生安装事件。
 * @param page - 当前用例的独立移动页面。
 */
async function openWithoutNativeInstallPrompt(page: Page): Promise<void> {
  await prepareContext(page.context());
  await page.addInitScript(/** 模拟浏览器没有向应用提供原生安装提示。 */ () => {
    window.addEventListener('beforeinstallprompt', /** 阻止本次页面收到原生安装事件。
     * @param event - 浏览器派发的原生安装事件。
     */ (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true });
  });
  await openHall(page);
  await expect(page.getByTestId('desktop-bookmark-card')).toHaveCount(0);
  const entrance = await unique(page, 'add-to-home-open-button');
  await expect(entrance).toHaveAccessibleName('添加到主屏幕');
  await entrance.tap();
  await expect(await unique(page, 'new-user-help-scroll-view')).toBeVisible();
}

test.describe('HALL-009：移动浏览器主屏幕入口', /** 在移动浏览器分别检查两种既有指南。 */ () => {
  test.skip(
    /** 桌面另由功能用例检查书签流程。
     * @param fixtures - 当前项目的设备类型。
     */ ({ isMobile }) => !isMobile,
    '移动浏览器专用',
  );

  test('iPhone Safari 标识打开分享菜单图文指南', /**
   * 检查点击手机原有入口后，iPhone 指南仍包含可访问的分享步骤。
   * @param fixtures - 当前浏览器页面。
   */ async ({ page }) => {
    await openWithoutNativeInstallPrompt(page);
    await expect(await unique(page, 'help-image')).toHaveAccessibleName(/分享按钮.*添加到主屏幕/);
  });

  test('独立显示模式隐藏主屏幕与书签入口', /**
   * 模拟已安装应用的浏览器显示模式，验证两类引导都隐藏。
   * @param fixtures - 当前浏览器页面。
   */ async ({ page }) => {
    await prepareContext(page.context());
    await page.addInitScript(/** 模拟独立显示，保留其他媒体条件的实际判定。 */ () => {
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = /** 让应用读到已安装模式。
       * @param query - 浏览器媒体查询。
       */ (query) => {
        const media = matchMedia(query);
        if (query === '(display-mode: standalone)') {
          Object.defineProperty(media, 'matches', { value: true });
        }
        return media;
      };
    });
    await openHall(page);
    await expect(page.getByTestId('add-to-home-open-button')).toHaveCount(0);
    await expect(page.getByTestId('desktop-bookmark-card')).toHaveCount(0);
  });

  test.describe('Android Chrome 标识', /** 在移动 Chromium 使用 Android Chrome 设备参数。 */ () => {
    const pixel = devices['Pixel 7'];
    test.use({ userAgent: pixel.userAgent, viewport: pixel.viewport, deviceScaleFactor: pixel.deviceScaleFactor });

    test('原生安装提示缺失时打开 Chrome 三步指南', /**
     * 检查真实页面展示的三步菜单指南。
     * @param fixtures - 当前浏览器页面。
     */ async ({ page }) => {
      await openWithoutNativeInstallPrompt(page);
      await expect(page.getByTestId('install-guide-step-title')).toHaveText([
        '打开 Chrome 菜单', '找到添加入口', '确认添加',
      ]);
    });
  });
});
