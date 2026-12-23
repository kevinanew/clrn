# PRIVATE-006：双账号真实同桌并完成一手德州

## 目的与前置条件

P1，已部署 staging，桌面与手机 Chromium。创建专用账号、`TESTING_API_TOKEN`、测试注册接口及真实牌桌服务均须可用。
房主通过创建 fixture 初始化 60 钻，第二账号独立注册并登录。私人牌局使用默认记分牌。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 房主读取九位房号、创建并停留在牌桌 | 实际创建响应返回本轮 UUID，牌桌等待开始 |
| 第二账号使用真实房号加入 | 两个独立页面均显示本轮唯一房名及私人房型 |
| 两人依次点击空座、确认带入，房主批准访客的带入申请 | 真实带入响应成功，双方实际入座且自身筹码为正，两页面均展示本人和对手 |
| 房主点击开始，当前行动者弃牌 | 双方发出下一手就绪请求，分别读取实际首手复盘，确认开始、弃牌、结算均属于本轮双方，生成双端实际截图 |
| 清理 | 关闭访客上下文，仅删除本次准确 UUID 房间，恢复并回读房主钻石 |

## 定位契约

使用 `copy-house-number-button`、`in-game-container-seat`、`buy-in-confirm-button`、
`buy-in-review-approve`、`texas-holdem-self-seated-marker`、`text-holdem-own-balance-text`、
`texas-holdem-player-container-${userId}`、`texas-holdem-start-room-timer-button`、
`texas-holdem-operation-button-fold`。通过真实弃牌 RPC 的手牌 ID 与双方 `/v1/game_log/user/{userId}/games` 复盘核对结算。

## 关联问题

[应用 Issue #5109](https://github.com/kevinanew/laiwan_react_native/issues/5109)；
PRIVATE-003 只验证真实加入，新增案例覆盖入座及实际手牌结束。
在已取得账号锁的环境执行 `npm run test:functional -- private-006-two-player-holdem`。
