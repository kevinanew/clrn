# HALL-007：切换到我的页面后键盘焦点不进入隐藏大厅

## 目的与前置条件

使用 390×844 Chromium 视口，从全新游客会话打开 H5 Staging，无需账号或业务数据。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 打开游客大厅，点击底栏「我的」 | 我的页面已选中并展示游客内容 |
| 连续按 Tab 遍历焦点 | 当前焦点及其祖先没有 aria-hidden=true |

原问题中隐藏大厅的通知按钮仍可被 Tab 聚焦，按 Enter 会意外进入登录页。

当前应用构建 0b2ba74e30f4d5f0aa5d800eefdcd97bc6fafb98 含此缺陷；为避免阻断默认 CI，暂时单独运行本例，修复版本通过后移除临时开关。

```sh
cd e2e
E2E_REPRODUCE_HIDDEN_TAB_FOCUS=1 E2E_EXPECT_BUILD_SHA=0b2ba74e30f4d5f0aa5d800eefdcd97bc6fafb98 \
  npm run test:functional:existing -- hall-007-hidden-tab-keyboard-focus --project desktop
```

## 关联问题

- [kevinanew/laiwan_react_native#7386](https://github.com/kevinanew/laiwan_react_native/issues/7386)
