# 窄屏游客登录方式页的 Staging 提示

关联 Issue：https://github.com/kevinanew/laiwan_react_native/issues/7371

320×568 英文游客从「Join Private Room」打开登录方式页面。用实际布局坐标检查 Staging 提示是否在「Forgot password」下方。用例无需账号，不进入登录表单，不创建房间。

从 CLRN 仓库根目录单独运行：

```sh
npm --prefix e2e ci
npm --prefix e2e exec -- playwright install chromium
E2E_EXPECT_BUILD_SHA=ea2b9fd npm --prefix e2e exec -- playwright test --config e2e/reproductions/sign-in-chooser-staging/playwright.config.ts
```

在 Staging 构建 `ea2b9fde705a936d1ba0e152af0451e85bcc49e4` 上，提示顶边与链接底边的距离为 −29.78125 px，预期至少为 0 px。复测时将 `E2E_EXPECT_BUILD_SHA` 改为含修复的构建提交。
