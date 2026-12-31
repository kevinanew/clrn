# Web CI 诊断摘要

在 GitHub Actions 打开本次运行的任务摘要，查看脱敏的用例结果、失败步骤和关键错误。
E2E、线上功能、交互/Freshchat、静态视觉和动画均在任务收尾时生成摘要。
取消、超时或 runner 失联时，摘要可能未能写入，可查看已产生的任务日志。

需要完整 Playwright HTML、原始截图、动画候选图或逐事件时间线时，按
[本地复现说明](../README.md#应用部署联动)检出相同测试提交，使用相同 H5 Release 重跑对应命令。
CI 不上传诊断文件或截图。静态和动画基准的人工审查在 Linux 本机完成，见[视觉测试说明](../visual/README.md#ci)。

本机收尾后，`.ci-diagnostics/README.md` 给出完整摘要，`manifest.json` 记录文件清单。
`identity.json` 关联运行编号、重试次数、测试提交、应用提交、Release 和分片。
`releaseServerId` 关联同轮静态服务，浏览器事件的 `contextId` / `pageId` 区分上下文和页面。
每次 Playwright 命令创建独立会话；每个用例、项目/视口、worker、重复及重试都有独立目录。
后续成功重试、候选基准比较、图集时钟对照及后续测试命令不会覆盖初次失败。

| 文件 | 来源及含义 |
| --- | --- |
| `browser.jsonl` | 导航前安装的公共上下文监听：所有级别 console 文本、pageerror、崩溃、请求/响应状态、失败和已有应用选线事件；覆盖手动上下文、新页面及 popup |
| `steps.jsonl` | 实际测试步骤和定位器、开始/结束、耗时、原始失败及测试执行输出；不保存输入值 |
| `timeline.jsonl` | 按宿主真实采集时间合并同例记录，不受动画虚拟时钟影响 |
| `proxy-*/proxy.jsonl` | 代理进程启动后到退出的现有 stdout/stderr；静默不表示没有错误 |
| `release-*/release-server-events.jsonl` | 既有 Release 服务采集器的持久化副本，覆盖启动、请求和退出清理 |
| `attachment-*` | 在下一条命令清理报告前复制的现有路径型截图/录像、内存型 PNG/JPEG/WebM 及 connection-diagnostics 附件，与用例同目录并保留原附件名的关联记录 |
| `auth-*` | 视觉测试正式用例之前的登录态采集及验证上下文输出 |
| `*-manifest.json` | 各来源容量、保留时间范围、丢弃和截断统计 |

未启用录像的测试不会新增录像；不会开启网络 trace 或原始流量录制。

`test.step-start` 表示驱动发出操作，`driver-completed` 表示驱动完成，不能据此认定应用已经处理。
应结合后续断言、页面输出或已有应用事件判断。未收到 HTTP 响应时记录
`status=unavailable response=not-received`；仅在实际收到响应时保存真实状态，不把断连推断成 HTTP 500。
错误保留可观察到的类型、网络代码、阶段与状态；不会推测内部切线原因。

日志只修改副本，复用已有连接资料脱敏规则；不读取 console 参数对象，不收集认证缓存、请求/响应正文或头部。
自由文本隐藏凭据字段、环境中的 Secret 值、认证串、地址和结构化对象/数组。
stdout/stderr 按完整行脱敏，跨数据块的凭据不会拆开保存；未换行尾部只在正常收尾时输出。
输入动作标题的输入值与定位器不能可靠区分，整个标题隐藏并明确标记；其他动作继续保留脱敏定位器。
失败异常隐藏可能重复输入值的 Playwright Call log，保留其前面的错误原因、类型及网络代码。
子进程的 UTF-8 输出按完整字符解码后再脱敏，避免非 ASCII 凭据被数据块拆开。
超长行超过 65536 字符时整行丢弃，并记录丢弃字符数；丢弃期间仍跟踪结构及转义，正文续行继续隐藏。

浏览器、步骤、测试输出和代理输出每来源最多 8 MiB，保留最早事件，超过容量后丢弃后续事件；
每文本字段最多保留脱敏后前 2000 字符。来源清单记录准确丢弃条数、字节、截断字符数和时间范围。
Release 服务保留最早 10000 事件并记录丢弃量；既有连接及代理诊断历史仍保留最近 5000 事件和 dropped 计数。
总清单逐项说明浏览器、步骤、代理及 Release 日志是否取得文件；文件存在也可能仅含采集生命周期。
持久化目录位于 `.ci-diagnostics/`，独立于会被 Playwright 清理的 `test-results/`。

应用未输出、构建时删除、系统已覆盖的日志，以及未接入的后端内部日志均不可恢复。
缺少日志不能证明没有发生错误；采集不可用、未开始测试或收尾未完成都应结合 Actions 原步骤判断。

本机仅验证本次日志链路，无需真实账号或业务服务：

```sh
node --import tsx --test e2e/helpers/diagnostic-log.test.ts e2e/helpers/diagnostic-reporter.test.ts e2e/helpers/diagnostic-attachments.test.ts e2e/helpers/diagnostic-recorder.test.ts e2e/helpers/diagnostic-persistence.test.ts e2e/helpers/ci-diagnostics.browser.ts scripts/release-diagnostics.test.mjs scripts/ci-web-diagnostics.test.mjs
node --test --test-name-pattern='完整测试命令' scripts/release-web.test.mjs
```

浏览器自测使用已安装的 Chromium 和 Python 标准库测试源，覆盖成功、受控失败、超时、重试成功、
早期 console、新页面、真实 503、无响应断连、截图关联及公开哨兵脱敏，并确认失败退出码未被覆盖。
手动上下文及真实页面崩溃也有独立关联；Release 测试验证成功、失败和取消后的清理日志。
输入自测还覆盖移动/桌面视口和简繁英语言下的 fill、type、insertText、嵌套标题及最终任务摘要。
