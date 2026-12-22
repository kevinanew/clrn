# AUTH-004：手机号及区号选择

## 目的与前置条件

P1：手机号登录表单的输入、国家区号回填及密码方式切换。默认 https://h5.page.shafayouxi.org/，简体中文，桌面 Chrome 与 iPhone 13 Chromium，独立游客上下文，不需要账号或业务数据。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 打开登录 → 手机号登录 → 选择中国香港 +852 → 填写非真实号码 → 切换密码登录 | 选区号后填写号码可回读，区号显示 +852，密码字段被遮蔽。 |
| 320×568 移动视口从游客大厅点击「加入私人房间」→ 电话号码登录 | Staging 提示位于登录/注册按钮及密码登录入口下方，三者互不遮挡，滚动可见提示。 |

窄屏回归由默认功能测试收集。单独复测可在 `e2e/` 运行：

```sh
npm ci
npm run test:functional:existing -- auth-004-phone-country-code --project mobile --grep 窄屏
```

默认 CI 按本轮固定 H5 Release 运行，线上复测设置 `E2E_EXPECT_BUILD_SHA` 核对应用提交。

## 窄屏多语言链接回归

关联缺陷 kevinanew/laiwan_react_native#7525：西班牙语和日语均使用 320×844 Chromium 移动视口及独立游客会话，检查密码登录、找回密码两个入口及全部文字行位于其可用宽度内，并保留至少 1px 水平或垂直间距。允许换行，无业务数据提交。默认功能 CI 自动发现；独立执行 `npm run test:functional:existing -- auth-004-phone-country-code --project mobile --grep 窄屏电话登录链接`（在 e2e 目录运行）。

## 定位契约

phone-number-input、country-code-selector、pick-country-code-container、country-code-list-item-852、sms-request-code-button、password-sign-in-button、password-input（手机号密码页为容器，其内唯一 input 为密码框）。使用 data-testid 并断言当前可见目标唯一。缺少目标时失败，不跳过；无需业务接口写入。

## 关联问题

- [kevinanew/laiwan_react_native#7515](https://github.com/kevinanew/laiwan_react_native/issues/7515)
- [反馈 PR #7517](https://github.com/kevinanew/laiwan_react_native/pull/7517)
- [修复 PR #7519](https://github.com/kevinanew/laiwan_react_native/pull/7519)


2026-09-26 已使用真实 Playwright 探索线上入口。初始国家区号异步加载并随访问地区变化（本机 +86、GitHub CI +1），等待有效数字区号就绪后再操作。线上切换国家区号会清空已有号码，本案例先选区号再填写，不断言保留旧输入。区号列表有常用地区及字母分组，853 可能重复；使用当前可见且唯一的 852。不注册、不发验证码、不改密、不提交登录凭据。

关联 [应用缺陷 #7534](https://github.com/kevinanew/laiwan_react_native/issues/7534)：在320×844移动视口中，西语、日语、葡语、英语、印地语、简中、繁中分别进入真实游客电话密码登录页，使用实际输入内容裁切范围和占位文字字体宽度验证文字不遮挡眼睛图标，点击显示与隐藏按钮确认测试输入值保持。仅使用构造文字，不提交登录。
