# HALL-009 桌面书签和移动主屏幕入口

关联 Issue：https://github.com/kevinanew/laiwan_react_native/issues/7084

游客大厅无需账号，不建房，不提交业务操作。在 Playwright Chromium 中使用桌面和触控项目。浏览器操作系统及手机型号由设备标识模拟。

| 入口 | 步骤 | 预期 |
| --- | --- | --- |
| 桌面宽屏 | 在 1440×900 打开游客大厅，点击「添加到书签」 | 卡片在应用可视区右边。Windows 显示 Ctrl+D，macOS 显示 ⌘D |
| 桌面收窄 | 将视口收窄至 520×780 后恢复，关闭卡片并打开登录 | 留白不足时卡片隐藏，应用控件可点击。关闭卡片后应用可视区的位置和尺寸一致 |
| iPhone | 打开主屏幕入口 | 原有分享菜单步骤图可见，保留可访问的文字指南 |
| Android | 浏览器未提供原生安装提示时打开主屏幕入口 | 显示原有 Chrome 三步说明 |
| 已安装 | 已安装应用以独立显示模式进入大厅 | 两种入口均隐藏 |

`test.spec.ts` 由现有 Staging 功能回归执行，覆盖上线前后共用的移动行为。原生安装提示缺失与已安装显示模式通过本页浏览器事件和媒体查询模拟。iOS 和 Android 原生应用不在此 H5 浏览器用例的执行范围内。

`feature.spec.ts` 严格验证桌面书签，在包含功能的固定构建上单独执行。从 `e2e/` 运行：

```sh
CLRN_RELEASE_WEB_ROOT=<已导出的本地或固定发布构建目录> \
CLRN_EXPECTED_APPLICATION_COMMIT=<应用完整提交> \
node ../scripts/with-release-web-server.mjs \
  npx playwright test --config cases/bookmark.config.ts --project=desktop hall-009-desktop-bookmark
```

在同一构建核对移动行为与 390×664、390×844 的首屏安装及快速开始：

```sh
CLRN_RELEASE_WEB_ROOT=<相同构建目录> \
CLRN_EXPECTED_APPLICATION_COMMIT=<相同应用提交> \
node ../scripts/with-release-web-server.mjs \
  npx playwright test --config cases/bookmark.config.ts --project=mobile hall-009-desktop-bookmark hall-006-guest-install-hint-overlap
```


提审期间如需验证同一提交的本地 Expo，先在应用工作副本确认 `git status --porcelain` 为空并记录 `git rev-parse HEAD`，再运行 `yarn start:web`。CLI 使用该服务的显式回环地址。从 `e2e/` 运行：

```sh
CLRN_BOOKMARK_WEB_ORIGIN=http://127.0.0.1:9000 \
  npx playwright test --config cases/bookmark.config.ts
```

应用合并并部署到 Staging 后，使用包含该应用提交的固定发布包重跑桌面与移动用例。
