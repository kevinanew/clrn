# AUTH-010 浏览器首选语言与 H5 启动

独立游客上下文使用 Chromium 实际提供的 `en-US` 与 `en`，逐个验证
`navigator.language`、`navigator.languages`、入口文档 HTTP 200 与构建版本。
两个会话都应显示 Staging 提示或大厅，且页面运行时没有无效语言标记错误。
用例保留正常浏览器启动和应用初始化，无需登录或模拟业务响应。

CI 用本轮校验过的固定 Release，自动在桌面和移动项目发现用例。在 `e2e` 目录可定向运行：

```sh
npm run test:functional:existing -- auth-010-browser-locale-startup
```

来源：[应用缺陷 #7721](https://github.com/kevinanew/laiwan_react_native/issues/7721)
及[应用修复 #7724](https://github.com/kevinanew/laiwan_react_native/pull/7724)。
