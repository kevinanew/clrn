import { defineConfig } from '@playwright/test';
import { environment } from '../../helpers/environment';

export default defineConfig({
  testDir: '.',
  testMatch: 'sign-in-chooser.scenario.ts',
  workers: 1,
  retries: 0,
  outputDir: '../../test-results/sign-in-chooser-staging',
  use: {
    baseURL: environment.stagingUrl,
    channel: 'chromium',
    viewport: { width: 320, height: 568 },
    locale: 'en-US',
    isMobile: true,
    hasTouch: true,
    screenshot: 'only-on-failure',
  },
});
