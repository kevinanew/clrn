import { expect, test } from '../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../helpers/assertions';
import { environment } from '../../helpers/environment';
import { openHall, prepareContext, unique } from '../_shared/page';

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`AUTH-006：${viewport.width}×${viewport.height} 登录协议与隐私入口可访问`, /**
   * 验证游客登录方式页能通过垂直滚动访问底部两项法务入口。
   * @param root0 - 独立游客浏览器上下文及页面。
   */ async ({ page, context }) => {
    await page.setViewportSize(viewport);
    await prepareContext(context);
    await openHall(page);
    if (environment.expectedBuildSha) {
      await expectBuildVersion(page, environment.stagingUrl);
    }
    await (await unique(page, 'invite-friend-button')).click();
    const agreement = await unique(page, 'user-agreement-button');
    const privacy = await unique(page, 'user-privacy-button');
    // 使用真实滚轮操作，避免 Playwright 点击前自动滚动掩盖视口裁切。
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await page.mouse.wheel(0, 700);
    await expect.soft(agreement, '用户协议应完整进入视口').toBeInViewport({ ratio: 1 });
    await expect.soft(privacy, '用户隐私应完整进入视口').toBeInViewport({ ratio: 1 });
  });
}
