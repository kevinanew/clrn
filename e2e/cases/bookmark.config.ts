/** 在固定发布包或显式指定的本地 Expo 中验证 HALL-009 及相邻的移动入口。 */
import { defineConfig } from '@playwright/test';
import { environment } from '../helpers/environment';
import functional from './playwright.config';

const localOrigin = process.env.CLRN_RELEASE_WEB_ROOT ? undefined : process.env.CLRN_BOOKMARK_WEB_ORIGIN;

/** 复用已校验的发布入口，或允许明确指定的本机 Expo 服务。 */
function bookmarkTestOrigin(): string {
  if (!localOrigin) return environment.stagingUrl;
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/?$/.test(localOrigin)) {
    throw new Error('书签开发构建必须使用带端口的 HTTP 回环入口');
  }
  return new URL(localOrigin).href;
}

export default defineConfig(functional, {
  projects: functional.projects?.map(
    /** 只分配与本项目设备匹配的场景。
     * @param project - 现有功能测试项目。
     */ (project) => ({
      ...project,
      testMatch: project.name === 'desktop'
        ? 'hall-009-desktop-bookmark/feature.spec.ts'
        : ['hall-009-desktop-bookmark/test.spec.ts', 'hall-006-guest-install-hint-overlap/test.spec.ts'],
    }),
  ),
  use: { ...functional.use, baseURL: bookmarkTestOrigin() },
});
