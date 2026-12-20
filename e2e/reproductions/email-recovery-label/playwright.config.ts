/** 邮箱找回密码已知布局缺陷的独立回归，修复前不进入默认 CI。 */
import { defineConfig, devices } from '@playwright/test';
import { environment } from '../../helpers/environment';

export default defineConfig({
  testDir: '.',
  testMatch: 'email-recovery-label.scenario.ts',
  workers: 2,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  outputDir: '../../test-results/email-recovery-label',
  reporter: [['list']],
  use: {
    ...devices['iPhone 13'],
    defaultBrowserType: 'chromium',
    channel: 'chrome',
    viewport: { width: 390, height: 844 },
    baseURL: environment.stagingUrl,
    screenshot: 'only-on-failure',
  },
});
