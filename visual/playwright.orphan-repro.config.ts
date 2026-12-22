/** 只运行 #248 的独立预期失败复现；默认视觉入口仍仅收集 spec。 */
import { defineConfig } from '@playwright/test';
import config from './playwright.config';

export default defineConfig({ ...config, testMatch: '**/orphanRoomRecovery.repro.ts' });
