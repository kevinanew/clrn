/** 单独运行窄屏 Staging 提示布局复现，修复验证前不进入默认套件。 */
import { defineConfig, devices } from '@playwright/test';
import { environment } from '../../helpers/environment';

const viewport = { width: 320, height: 568 };

export default defineConfig({
  testDir: '.',
  testMatch: 'compact-viewport.scenario.ts',
  outputDir: '../../test-results/compact-login',
  workers: 1,
  retries: 0,
  timeout: 90_000,
  reporter: 'list',
  use: {
    ...devices['iPhone 13'],
    browserName: 'chromium',
    channel: 'chrome',
    viewport,
    contextOptions: { screen: viewport },
    locale: 'en-US',
    baseURL: environment.stagingUrl,
  },
});
