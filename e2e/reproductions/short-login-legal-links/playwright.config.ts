/** 小屏登录协议入口的定向回归，在修复构建验证前单独运行。 */
import { defineConfig, devices } from '@playwright/test';
import { environment } from '../../helpers/environment';

export default defineConfig({
  testDir: '../../cases/auth-006-legal-documents',
  testMatch: 'short-screen.scenario.ts',
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  outputDir: '../../test-results/short-login-legal-links',
  use: {
    ...devices['iPhone 13'],
    browserName: 'chromium',
    channel: 'chromium',
    locale: 'zh-CN',
    baseURL: environment.stagingUrl,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
