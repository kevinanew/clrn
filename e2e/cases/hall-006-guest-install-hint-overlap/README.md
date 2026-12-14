# HALL-006：游客大厅安装提示不遮挡拼三张快速开始

## 目的与前置条件

使用 Chromium 的 iPhone 13 移动设备模拟，在 390×664 和 390×844 两个内容区视口分别以新的浏览器上下文打开 Staging 游客大厅。无需账号，不创建业务数据。安装提示仅在普通移动浏览器显示，桌面项目不执行本例。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 打开游客大厅，保持首屏未滚动 | 「添加到主屏幕」提示位于视口内 |
| 检查拼三张「快速开始」文字中心的浏览器命中元素 | 命中「快速开始」按钮或其子元素，安装提示没有拦截该位置 |

命中检测不发起匹配。实际 Staging 复测从 CLRN 根目录运行：

```sh
cd e2e
npm ci
E2E_EXPECT_BUILD_SHA=61c6cd9bbc11c2242b572780877dcabade7dae28 \
  npm run test:functional:existing -- hall-006-guest-install-hint-overlap --project mobile
```

上述 SHA 对应本次修复构建。复测其他版本时使用已部署版本的完整提交编号，默认 CI 由本轮固定 Release 提供构建版本。

## 定位契约

检查当前可见的唯一游客标记 `hall-auth-state-signed-out` 和安装提示 `add-to-home-open-button`。以拼三张卡片内的 `matching-title-game-name` 确定唯一的 `matching-title-play-now-text`，再验证其中心点归属 `quick-start-match-game`。

## 关联问题

- [kevinanew/laiwan_react_native#7339](https://github.com/kevinanew/laiwan_react_native/issues/7339)
- [kevinanew/laiwan_react_native#7340](https://github.com/kevinanew/laiwan_react_native/pull/7340)
- [kevinanew/clrn#164](https://github.com/kevinanew/clrn/pull/164)
