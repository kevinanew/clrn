# SETTINGS-010：金币余额进入商城

## 目的与前置条件

优先级 P2。访问已部署的 staging，简体中文，桌面 Chrome 与手机 Chromium 各一份独立上下文。账号要求：已有测试账号。

使用 `_shared/read-account-fixture.ts` 的 `signedInAccount`，每例真实登录已有账号，不自动注册、不保存登录 trace。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 进入我的并等待实际钱包响应 | HTTP 和业务成功，页面金币余额与响应一致 |
| 点击金币余额 | 商城收到 coin，商城余额与我的一致 |
| 观察初始分类 | 金币商品进入视口，钻石商品和礼品卡离开视口 |

## 定位契约

`coin-balance-text`、`coin-button`、`base-mall-screen-container`、`mall-coin-balance-text`、`diamond-goods-list`。
唯一目标检查当前可见页面内的数量；分页内容额外使用 `toBeInViewport()` 区分离屏页。
通过「兑换金币」标题和礼品卡购买说明识别各自分类。

只读接口：`PUT /v10/wallet/<user_id>`，核对 HTTP、业务状态和 coin 余额。

## 关联问题

SETTINGS-003 从 mall 菜单进入钻石商品；本例检查金币余额入口及默认分类。

从应用仓库 2026-10-07 的 agent-browser 探索及 2026-10-09 的去重结果迁入。测试不导入应用源码，不替换业务接口。迁入后的执行结果见 [覆盖盘点](../COVERAGE.md)。

2026-10-07 和 2026-10-09 曾确认点击金币余额却默认展示礼品卡。应用 `src/mall/base/controller/BaseMallScreen.js` 开启 USDT 时的金币索引与实际标签顺序不一致。本例保留“默认显示金币”的预期，不将礼品卡作为正确结果。

应用修复及复测记录见 [kevinanew/laiwan_react_native#7356](https://github.com/kevinanew/laiwan_react_native/issues/7356)。
本例直接检查点击金币余额后的初始分类，纳入桌面及手机的 `test:functional:existing`。
复测指定部署时，将 `staging_commit` 设置为已部署的应用完整提交编号，从 `e2e/` 运行以下命令校验页面构建号和初始分类。

```sh
E2E_EXPECT_BUILD_SHA="$staging_commit" npm run test:functional:existing -- settings-010-coin-mall-entry
```
