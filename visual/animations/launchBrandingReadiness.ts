import { expect, type Page } from '@playwright/test';

/**
 * 等待启动页的 React Native Web 背景图完成解码；其原始 img 不可见，通用图片检查会跳过。
 * @param page - 已暂停动画时钟的真实启动页面。
 */
export async function waitForLaunchBackground(page: Page): Promise<void> {
  const background = page.getByTestId('launch-screen-container').locator('img[src*="/launch-background-"]');
  await expect.poll(/** 使用宿主时间等待实际背景资源，保留窗口内的动画时刻。 */ () => background.evaluate(/**
   * 检查原始图片已取得有效像素，再等待解码；加载失败时断言保持失败。
   * @param element - 用来呈现当前启动背景的原始图片。
   */ async element => {
    const image = element as HTMLImageElement;
    if (!image.complete || image.naturalWidth === 0) return false;
    await image.decode();
    return true;
  }), { message: '启动背景图必须在品牌动画首帧前完成解码', timeout: 15_000 }).toBe(true);
}
