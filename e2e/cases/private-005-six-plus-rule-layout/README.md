# PRIVATE-005：窄屏短牌德州规则可读性

## 目的与前置条件

优先级 P2。使用 CLRN 固定的 H5 Staging Release，葡萄牙语和 390×844 视口。从默认既有账号功能回归使用独立只读会话。所有操作停留在开房表单，切换规则只修改表单草稿。

## 步骤与预期

| 操作 | 预期 |
| --- | --- |
| 进入私人房间，选择创建短牌德州 | 显示葡萄牙语规则 |
| 等待字体加载并检查第三项 | 完整规则位于可见边界内 |
| 依次选择第一项和第三项 | 第三项的选中图标更新 |

## 定位契约

`private-room-tab`、`create-game-button`、`game-type-button-texas_six_plus`、`six-plus-rule-title-text`、`six-plus-rule-item-0`、`six-plus-rule-item-2` 及其文本标签。
