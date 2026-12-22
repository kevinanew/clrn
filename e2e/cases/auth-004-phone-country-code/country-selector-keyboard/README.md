# AUTH-004：国家地区选择器入口键盘激活

## 目的与前置条件

P1；简体中文，桌面 Chrome 与移动 Chromium，独立游客上下文。不需要账号或业务数据。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 打开游客手机号登录表单，Tab 聚焦国家地区选择器入口，分别按空格和回车 | 两次均打开区号列表，选择中国香港后正确回填 +852，选择器具备按钮语义。 |

## 定位契约

`hall-sign-in-button`、`sign-in-button`、`country-code-selector`、`pick-country-code-container`、`country-code-list-item-852`。等待真实区号就绪，不注册、不发送短信、不提交凭据。

## 关联问题

[主应用缺陷 #7533](https://github.com/kevinanew/laiwan_react_native/issues/7533)，[修复 PR #7578](https://github.com/kevinanew/laiwan_react_native/pull/7578)。由默认功能 CI 自动发现。
