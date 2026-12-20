# H5 窄屏多语言登录按钮布局复现

关联 Issue：https://github.com/kevinanew/laiwan_react_native/issues/7423

独立 Playwright 配置在 320×568 CSS px 手机视口使用游客会话，进入登录方式页，通过语言选择实际切换全部七种语言，测量用户名/邮箱登录按钮的渲染文字边界。要求文字容器完整位于按钮内部、每行文字两侧至少有 8 CSS px 内边距。无需测试账号，不创建业务数据。

在仓库根目录运行：

```shell
npm ci
E2E_EXPECT_BUILD_SHA=4870f6edae0b4d07e6092fc83b84ac27dd5bdb2c npx playwright test --config e2e/reproductions/login-button-label/playwright.config.ts
```

需安装 Chrome。应用修复部署后，将 E2E_EXPECT_BUILD_SHA 换成包含修复的实际构建提交，重新运行。用例暂不被默认 CI 收集，验证修复后移入功能回归套件。
