import type { BrowserContext, Page } from '@playwright/test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
import { openHall, unique } from '../_shared/page';

/** 打开独立游客会话的本地化下载帮助列表，供同一页面的不同教程回归使用。
 * @param page - 当前浏览器页面。
 * @param context - 独立的浏览器上下文。
 * @param language - 实际应用的语言资源代码。
 */
export async function openLocalizedDownloadHelp(page: Page, context: BrowserContext, language: string): Promise<void> {
  await page.setViewportSize({ width: 320, height: 568 });
  await context.addInitScript(/** 为新游客会话初始化选定语言。
   * @param code - 当前测试语言代码。 */ code => localStorage.setItem('app.language.code.key', code), language);
  await openHall(page);
  if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
  await (await unique(page, 'settings-tab')).click();
  await (await unique(page, 'download-help')).click();
}
