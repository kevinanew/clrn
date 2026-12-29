/** 使用与正式功能回归相同的浏览器和账号配置，单独验证尚未发布的客户端功能。 */
import { defineConfig } from '@playwright/test';
import functional from './playwright.config';

export default defineConfig(functional, {
  testMatch: ['**/feature.spec.ts'],
  expect: { timeout: 30_000 },
});
