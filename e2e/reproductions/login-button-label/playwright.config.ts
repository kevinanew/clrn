/** 独立运行已知的窄屏登录按钮缺陷复现，修复前不加入默认回归。 */
import { defineConfig, devices } from '@playwright/test';
import { environment } from '../../helpers/environment';

export default defineConfig({
  testDir: '.',
  testMatch: 'login-button-label.scenario.ts',
  workers: 1,
  retries: 0,
  timeout: 180_000,
  outputDir: '../../test-results/login-button-label',
  reporter: 'list',
  use: {
    ...devices['iPhone 13'],
    browserName: 'chromium',
    channel: 'chrome',
    viewport: { width: 320, height: 568 },
    baseURL: environment.stagingUrl,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
});
