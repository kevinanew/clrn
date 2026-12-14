# H5 大厅安装提示遮挡拼三张快速开始

关联 Issue：https://github.com/kevinanew/laiwan_react_native/issues/7339

在 CLRN 根目录安装 `e2e/` 依赖，并运行以下独立用例。

```sh
npm --prefix e2e ci
E2E_EXPECT_BUILD_SHA=eb1452956449278eff630a5b054d090d68a31ddd \
  npm --prefix e2e exec -- playwright test --config e2e/reproductions/install-hint-overlap/playwright.config.ts
```

每个用例通过全新浏览器上下文进入游客大厅，保持首屏未滚动。390×664 上，拼三张「快速开始」文字中心应命中其按钮，缺陷版本实际命中「添加到主屏幕」浮层。390×844 是对照，安装提示应可见，且快速开始仍可点击。用例只检查命中位置，不登录、不触发匹配，也不创建业务数据。

修复部署后，用实际修复构建的提交值替换 `E2E_EXPECT_BUILD_SHA`，两种视口通过后将用例接入默认回归。
