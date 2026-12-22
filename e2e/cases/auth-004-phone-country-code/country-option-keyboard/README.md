# AUTH-004 国家区号键盘激活回归

关联 [应用缺陷 #7516](https://github.com/kevinanew/laiwan_react_native/issues/7516)。

在桌面和移动 Chromium 的独立游客会话打开登录 → 电话号码登录 → 选择国家区号。真实 Tab 聚焦中国香港（+852），分别执行空格和回车，验证两种操作均关闭区号列表、回填 +852。不使用账号、不发送短信或提交业务数据。

默认功能 CI 自动发现此测试。单独执行：

```sh
npx playwright test -c e2e/cases/playwright.config.ts country-option-keyboard --grep '国家区号键盘'
```
