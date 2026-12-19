# HALL-007：切换到我的页面后键盘焦点不进入隐藏大厅

## 目的与前置条件

使用 390×844 Chromium 视口，从全新游客会话打开 H5 Staging，无需账号或业务数据。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 打开游客大厅，点击底栏「我的」 | 我的页面已选中并展示游客内容 |
| 连续按 Tab 遍历焦点 | 当前焦点及其祖先没有 aria-hidden=true |

原问题中隐藏大厅的通知按钮仍可被 Tab 聚焦，按 Enter 会意外进入登录页。

应用旧构建 `0b2ba74e30f4d5f0aa5d800eefdcd97bc6fafb98` 曾复现此缺陷。修复构建 `29196aabd67549a00479c55a4e6f598ef6f1703e` 的 H5 Staging 桌面及手机复测均通过，本例已纳入默认功能回归。默认 CI 按当前检出提交的 `deployments/staging.json` 固定 Release。本分支已同步至包含该修复的构建 `79f034ae322a281172fbb51656c3c0c4c94eddea`。直接运行单例时可指定该构建：

```sh
cd e2e
E2E_EXPECT_BUILD_SHA=79f034ae322a281172fbb51656c3c0c4c94eddea \
  npm run test:functional:existing -- hall-007-hidden-tab-keyboard-focus
```

## 关联问题

- [kevinanew/laiwan_react_native#7386](https://github.com/kevinanew/laiwan_react_native/issues/7386)
