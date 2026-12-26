# MESSAGE-003：未处理带入申请查询失败及重试恢复

## 目的与前置条件

P1；运行本轮固定 Staging 构建，简体中文，桌面 Chrome 和移动 Chromium。使用现有只读测试账号且未处理带入申请为空，不创建、审批或修改申请。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 登录后仅拦截本账号 `GET /v10/buy_in/auditor/{user}/applications/pending`，进入带入消息 | 实际 GET 网络中断，显示错误和重试，禁止显示成功空状态 |
| 点击重试，保持故障 | 再次发起实际 GET，仍显示错误和重试 |
| 解除故障，点击同一个重试按钮 | 真实 HTTP 200，`applications=[]`、`next_page=""`；错误和重试消失，显示「牌局消息已经全部处理」 |

## 定位契约

`message-tab`、`message-notification-item-buy-in`、`game-buy-in-application-list-screen`、`buy-in-load-error-message`、`buy-in-load-retry-button` 和 `empty-page-text`。真实 API + 部分模拟，仅指定 GET 的独立 mitmproxy 网络中断，其他请求与解除故障后的请求保持真实。独立浏览器上下文与代理进程收尾关闭，不保留登录凭据或 trace。

## 关联问题

[主应用缺陷 #7524](https://github.com/kevinanew/laiwan_react_native/issues/7524)；[反馈 PR #7560](https://github.com/kevinanew/laiwan_react_native/pull/7560)；[修复 PR #7561](https://github.com/kevinanew/laiwan_react_native/pull/7561)。

## 带入消息重试界面验收

[主应用新功能 #7604](https://github.com/kevinanew/laiwan_react_native/issues/7604) 的验收使用包含该功能的固定 H5 构建。常规 `test.spec.ts` 同时兼容发布前后的错误界面。严格验收在该目录的 `feature.spec.ts`，从 `e2e/` 执行以下命令，复用只读 Staging 账号和同一桌面、移动配置。

```sh
CLRN_RELEASE_WEB_ROOT=<固定构建目录> \
CLRN_EXPECTED_APPLICATION_COMMIT=<应用完整提交> \
node ../scripts/with-test-account.mjs -- \
  node ../scripts/with-release-web-server.mjs \
  npx playwright test --config cases/feature.config.ts message-003
```

- 两个页签首次返回模拟 HTTP 429 时均显示完整错误。移动 320×568 的首屏可见提示和重试按钮。
- 代理挂起重试时显示加载指示和禁用状态。再次点击不增加请求。释放后同一次请求返回 429，按钮恢复；后续成功时显示原空态。
- 已处理列表先返回模拟的 12 条首页。触底请求下一页时返回 429，显示紧凑提示并保留首页。手动重试原游标 `interaction-page-2`，追加 3 条，不重载首页或重复记录。
- 只模拟本账号的申请 GET，其他 Staging 读取和预检透传。429 用于单独观察手动重试的请求次数，默认回归继续验证传输中断。H5 的 React Native Web 列表不提供原生下拉刷新手势。
