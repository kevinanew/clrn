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
