# AUTH-001：用户名登录表单

## 目的与前置条件

P1；线上 staging；桌面及手机；游客，不提交登录请求。常规表单使用简体中文，320×568 移动视口使用英文复测 Staging 提示布局，并切换全部七种语言验证登录按钮文案。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 大厅点击登录、用户名或邮箱登录 | 用户名和密码输入框可见 |
| 填写示例文字 | 输入值正确，密码框的类型为 password |
| 查看找回密码入口 | 入口可见 |
| 320×568 移动视口从大厅点「加入私人房」，停在登录方式页 | Staging 提示及正式版链接不遮挡「Forgot password」 |
| 320×568 移动视口从大厅点「加入私人房」，进入用户名／邮箱登录 | Staging 提示及正式版链接不遮挡密码框、自动登录说明和找回密码入口 |
| 320×568 移动视口进入登录方式页，依次切换日语、英语、简体中文、繁体中文、西班牙语、葡萄牙语、印地语 | 用户名或邮箱注册及登录文案、推荐角标和分隔文字均随语言切换。按钮文字完整位于边框内，每行左右至少留有 8 CSS px，推荐角标不遮挡按钮文案或分隔文字。 |

窄屏用例已由默认功能测试收集。单独复测可在 `e2e/` 运行：

```sh
npm ci
npm run test:functional:existing -- auth-001-login-form --project mobile --grep 窄屏
```

线上复测指定 `E2E_EXPECT_BUILD_SHA` 核对应用提交。默认 CI 使用该次运行的固定 H5 Release。

## 定位契约

`hall-sign-in-button`、`username-or-email-sign-in-button`、`username-input`、
`username-or-email-recommended-badge`、`separator-with-or-text`、`password-input`、
`forget-password-button` 均应唯一。窄屏场景通过 `personal-house-join` 进入登录，检查
`switch-to-production-tip-container` 与登录方式页 `forget-password-button-title` 的可见元素边界。进入用户名或邮箱表单后，检查该提示与密码框、`auto-sign-in-text`、找回密码入口的可见元素边界。

## 关联问题

示例文字不对应测试账号，不提交，因此不会触发自动注册。

- [kevinanew/laiwan_react_native#7366](https://github.com/kevinanew/laiwan_react_native/issues/7366)
- [kevinanew/laiwan_react_native#7367](https://github.com/kevinanew/laiwan_react_native/pull/7367)
- [kevinanew/clrn#171](https://github.com/kevinanew/clrn/pull/171)
- [kevinanew/laiwan_react_native#7371](https://github.com/kevinanew/laiwan_react_native/issues/7371)
- [kevinanew/clrn#174](https://github.com/kevinanew/clrn/pull/174)

- [kevinanew/laiwan_react_native#7423](https://github.com/kevinanew/laiwan_react_native/issues/7423)
- [kevinanew/laiwan_react_native#7424](https://github.com/kevinanew/laiwan_react_native/pull/7424)
- [kevinanew/clrn#193](https://github.com/kevinanew/clrn/pull/193)
- [kevinanew/laiwan_react_native#7605](https://github.com/kevinanew/laiwan_react_native/issues/7605)
