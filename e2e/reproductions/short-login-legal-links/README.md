# H5 小屏登录法务入口回归

关联 Issue：https://github.com/kevinanew/laiwan_react_native/issues/7449

AUTH-006 的补充用例。独立游客上下文，选择大厅邀请朋友进入登录方式页，检查 390×844 对照视口及 320×568 小屏滚动后用户协议、用户隐私入口均完整位于视口。无需账号，无业务写入。

修复前从当前检出的部署记录下载并校验固定 Release，运行定向用例：

```sh
npm ci
node scripts/prepare-release-web.mjs > release.env
set -a
. ./release.env
set +a
node scripts/with-release-web-server.mjs npx playwright test --config e2e/reproductions/short-login-legal-links/playwright.config.ts
```

修复版本验证通过后，将 `short-screen.scenario.ts` 改为默认用例配置匹配的 `test.spec.ts` 模块导入方式，或增加默认配置的 testMatch 匹配项；更新 AUTH-006 文档并移除独立运行配置。
