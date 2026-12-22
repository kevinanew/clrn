# AUTH-004：窄屏电话密码登录协议布局

关联 [应用缺陷 #7526](https://github.com/kevinanew/laiwan_react_native/issues/7526)：在 320×568 移动视口中，简中、繁中、英语、西班牙语、葡萄牙语、印地语、日语分别使用独立游客会话，进入私人房登录门禁 → 电话登录 → 密码登录。登录按钮和协议均可滚动到视口内，并检查实际布局边界确保协议位于登录按钮下方。不提交登录或修改账号数据。


## 独立执行

在 e2e 目录运行 `npm run test:functional:existing -- auth-004-phone-country-code/password-agreement --project mobile`。固定 Release 由既有准备脚本校验，默认功能测试自动发现本用例。
