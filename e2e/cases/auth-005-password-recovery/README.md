# AUTH-005：找回密码入口表单

## 目的与前置条件

P1：邮件和短信两条找回密码路径的输入与返回导航。默认 https://h5.page.shafayouxi.org/，简体中文，桌面 Chrome 与 iPhone 13 Chromium，独立游客上下文，不需要账号或业务数据。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 用户名登录 → 找回密码 → 邮件/短信 → 填写联系方式 → 返回方式选择 → 返回用户名登录 | 对应输入可编辑，下一步可见，返回恢复选择页与原登录表单。 |
| 320×568 英文手机视口 → 私人房游客登录方式页 → Forgot password → Reset Password by Email → 填写邮箱 | 邮箱框右边界不超出表单；聚焦后返回按钮保持原位置。 |

## 定位契约

forget-password-button、reset-password-by-email-button、reset-password-by-sms-button、email-address-input、phone-number-input、next-button、back-button。使用 data-testid 并断言当前可见目标唯一。缺少目标时失败，不跳过；无需业务接口写入。

## 关联问题

2026-09-26 已使用真实 Playwright 探索线上入口。不会点击下一步，覆盖范围止于验证码发送之前；邮箱使用 example.invalid。不注册、不发验证码、不改密、不提交登录凭据。

### 窄屏邮箱表单回归

关联 [kevinanew/laiwan_react_native#7406](https://github.com/kevinanew/laiwan_react_native/issues/7406)。
修复前构建 `7fc52cd8e6b20b9d7aadfb47a4fbc399af170271` 和 `9880834aacafb99daaad65ed534495cc6133e456` 上该用例的邮箱框右边界断言失败。修复构建 `f6276356b3081532cf30390f7c40b2f81c64e033` 验证通过，已纳入默认功能回归。单独复测：

```sh
cd e2e
E2E_EXPECT_BUILD_SHA=f6276356b3081532cf30390f7c40b2f81c64e033 \
  npm run test:functional:existing -- auth-005-password-recovery --project mobile --grep 窄屏
```

### 找回密码方式键盘回归

关联 [kevinanew/laiwan_react_native#7530](https://github.com/kevinanew/laiwan_react_native/issues/7530)。
每种方式分别以独立游客会话通过私人房入口进入找回密码方式选择页，聚焦后按 Enter 或 Space，均应打开对应表单。使用 320×568 视口，桌面端与手机端均纳入默认功能回归。不填写联系方式、不发送验证码。

```sh
cd e2e
npm run test:functional:existing -- auth-005-password-recovery --grep 键盘
```
