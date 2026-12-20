# H5 邮箱找回密码标签布局回归

关联 Issue：https://github.com/kevinanew/laiwan_react_native/issues/7427

游客模式通过每日奖励进入忘记密码，选择邮箱找回。390×844 手机视口测试应用当前七种支持语言，断言邮箱字段标签没有被截断。

```sh
npm ci
E2E_EXPECT_BUILD_SHA=b595bf91b440510a65c3410f72caac04ba19a377 npx playwright test --config e2e/reproductions/email-recovery-label/playwright.config.ts
```

不登录、不提交邮箱或发送验证码。修复前独立运行，修复后使用修复构建重新执行并纳入默认回归。
