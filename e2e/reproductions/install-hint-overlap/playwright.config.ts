/** 独立运行安装提示遮挡复现，待修复部署并通过后再纳入默认回归。 */
import { defineConfig, devices } from '@playwright/test';
import { environment } from '../../helpers/environment';

export default defineConfig({
  testDir: '.',
  testMatch: 'guest-quick-start.scenario.ts',
  outputDir: '../../test-results/install-hint-overlap',
  reporter: 'list',
  workers: 1,
  retries: 0,
  timeout: 90_000,
  use: {
    ...devices['iPhone 13'],
    browserName: 'chromium',
    channel: 'chromium',
    baseURL: environment.stagingUrl,
    locale: 'zh-CN',
    screenshot: 'only-on-failure',
  },
});
