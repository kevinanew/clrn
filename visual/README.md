# 视觉回归测试（Web）

CI 下载触发提交中指定的 H5 Release，校验后启动任务独占的静态 Web Server，登录态采集和所有截图分片访问同一入口。测试不检出应用源码、不重新构建 Web 包；业务接口仍连接 Staging。未配置 Release 的本地手动运行默认访问 `https://h5.page.shafayouxi.org/`。准备和运行命令见[仓库说明](../README.md#应用部署联动)。
用例与辅助代码使用 TypeScript；截图对比在 Docker/Linux 中运行以保持字体和渲染环境一致。
测试账号见 [测试账号与权限](../e2e/accounts.md)。

动画回归见 [动画套件](animations/README.md) 与 [覆盖清单](animations/COVERAGE.md)：使用独立命令
`npm run test:animations`，普通静态套件不收集动画用例。

德州与拼三张视觉用例及其登录态采集使用独立的 `mitmdump`，浏览器流量经过本机代理。
正常视觉场景完整透传 v12/v13 节点列表、所有候选节点的健康响应和 CORS 预检，由应用动态选线。
不指定首尔或其他固定节点，不将正常节点改成 503，也不把真实故障改成健康。登录态采集遵循相同规则。
App 视觉及所有登录态采集也经过独立代理；我的战绩用例通过专用 mitmproxy 提供数据。德州代理脚本位于 `cases/texas-holdem/mitmproxy/`，
复用 `../e2e/helpers/mitmproxy-*.ts` 的进程与控制客户端，以及
`../e2e/mitmproxy/response_overrides.py` 的响应字段覆盖工具；E2E 故障场景仍独立。
拼三张使用独立的 `cases/zhajinhua/mitmproxy/` 和 fixture，不加载德州代理脚本。
Docker 镜像安装 Python 3.12 与 mitmproxy 12.2.3；CI 的全部视觉任务也会安装。
已有镜像需先执行 `docker compose build visual`，再执行 `pnpm run test:texas`。
每例结束后停止代理并删除临时 CA，不保存网络 flow 或请求正文。

德州截图（包括 `zh-Hans_mobile_signed_in_texas_pre_game_chat`）中的 `0ms`
是 `fixedTexts` 固定文案，用于消除延迟变化造成的截图差异，不表示真实网速或代理延迟。
日志中的 `MITMPROXY > requests=..., stabilized=...` 用于确认真实流量经过代理。

## 最小 mock 规则

- 当前真实账号的资料、余额及统计透传，虚拟对手才使用完整夹具。混合资料批次只向上游查询本人，再补入本次回放的虚拟玩家；本人资料及新增字段原样保留。
- 战绩版本选择只修改真实成功响应的 `available_url_version`，其余字段和响应头保留。API 错误、非 JSON、字段缺失或类型变化均保留原响应，不用固定成功结果兜底；结构变化会记录 `Visual override skipped` 提示。
- 固定牌局、虚拟战绩、申请分支和故障注入继续使用场景夹具；它们只匹配本轮房间、账号或虚拟 ID。写操作隔离继续保留，避免回放操作落到服务端。
- 后续新增夹具优先覆盖真实响应中的最少字段；只有不存在于服务端的虚拟实体或必须隔离的操作才在 request 阶段完整返回。
- App HTTP 与老虎机/匹配 WebSocket 夹具集中在 `../e2e/mitmproxy/`，浏览器不注册响应路由。默认透传；仅在选中的场景启用最少数据，详见[逐项清单](../e2e/mitmproxy/README.md)。真实账号显示内容可能影响旧截图，基准差异需结合真实数据核对，不宜自动批量接受。

离线验证（无 staging 依赖）：

```bash
e2e/.venv/bin/python -m unittest discover -s e2e/mitmproxy -v
```

其中集成检查启动五个真实 mitmdump 入口（通用故障、德州、拼三张、战绩、俱乐部），连接本机模拟上游。
覆盖 v12 数组、v13 字典、候选节点变化、首尔延迟 1065 与其他节点健康并存、真实 503、非 JSON、压缩和 CORS 预检。

## 场景

我的战绩已覆盖新旧版、桌面／手机和三种语言，使用独立的 mitmproxy fixture。
详细状态及应用限制见 [战绩覆盖清单](cases/game-record/COVERAGE.md)。

| 页面 | 说明 | 登录态 | 固定填充 |
| --- | --- | --- | --- |
| 游客消息／我的 | 消息登录引导、游客资产提示 | 未登录 | |
| 登录语言选择 | 登录首页 → 切换语言 | 未登录 | |
| 手机号密码登录 | 手机号表单 → 密码登录模式 | 未登录 | |
| 大厅联合搜索 | 大厅 → 搜索首屏 | 测试账号 | |
| 每日奖励 | 大厅 → 七日签到与救济说明，不领取 | 测试账号 | 签到规则与当前状态 |
| 免费抽奖面板 | 大厅 → 免费抽奖，不点击抽奖 | 测试账号 | |
| 三种玩法高级设置 | 经典德州／拼三张／短牌 → 展开高级设置 | 测试账号 | 余额、房间名 |
| 大厅（未登录） | `/`，等待 `[data-testid="hall-sign-in-button"]` | 未登录 | |
| 大厅牌局登录提示 | 未登录大厅点击德州游客场，等待登录确认弹窗 | 未登录 | 房间列表 |
| 私人局 tab（未登录） | 底部 `private-room-tab`（等待 `guest-private-room-empty-state`） | 未登录 | |
| 俱乐部 tab（未登录） | 底部 `club-tab`，校验游客登录引导与导航栏 | 未登录 | |
| 登录首页 | 点击大厅「登录」后截图 | 未登录 | |
| 用户名登录页 | 登录首页 →「用户名或邮箱登录」表单 | 未登录 | |
| 忘记密码页 | 用户名登录页 →「忘记密码」方式选择 | 未登录 | |
| 忘记密码-邮箱表单 | 方式选择 →「邮箱重置」表单首屏（不提交） | 未登录 | |
| 手机号登录表单 | 登录首页 →「登录/注册」手机号表单首屏（不发码） | 未登录 | |
| 忘记密码-短信表单 | 方式选择 →「短信重置」表单首屏（不发码） | 未登录 | |
| 选国家区号 | 手机号登录表单 → `country-code-selector` | 未登录 | |
| 用户协议 | 登录首页 → `user-agreement-button` | 未登录 | |
| 隐私政策 | 登录首页 → `user-privacy-button` | 未登录 | |
| 大厅（已登录） | 固定账号登录后的大厅 | 测试账号 | |
| 消息 tab | 底部 `message-tab` | 测试账号 | |
| 消息-俱乐部通知 | 消息 tab → `message-notification-item-club`（空态） | 测试账号 | |
| 消息-带入申请 | 消息 tab → `message-notification-item-buy-in`（空态） | 测试账号 | |
| 消息-系统通知 | 消息 tab → `message-notification-item-system`（空态） | 测试账号 | |
| 私人局 tab | 底部 `private-room-tab`（等 `copy-house-number-button`，确认房屋数据加载完成） | 测试账号 | |
| 俱乐部 tab | 底部 `club-tab`（club API mock 为空列表，默认落在「我的俱乐部」） | 测试账号 | |
| 俱乐部-已加入多个俱乐部 | 俱乐部 tab → `club_tab_my_club`；独立 mitmproxy 为当前账号返回三个俱乐部，覆盖三语言及手机、桌面，共六张截图 | 测试账号 | 固定名称、成员人数及默认头像；核对三张卡片、空状态消失及代理接口命中 |
| 俱乐部-牌局空态 | 俱乐部 tab → `club_tab_room`（空态） | 测试账号 | |
| 俱乐部-牌局有数据 | 俱乐部 tab → `club_tab_room`；独立 mitmproxy 提供一间俱乐部和两条固定牌局 | 测试账号 | 仅本场景启用代理，核对俱乐部和牌局接口均经过代理 |
| 俱乐部-更多弹层 | 俱乐部 tab → `show-more-button`（不点选项） | 测试账号 | |
| 俱乐部-搜索 | 更多弹层 → `search-club-button`（空态，不输入） | 测试账号 | |
| 俱乐部-搜索命中结果 | 更多弹层 → 搜索页 → 输入固定关键字，由 mitmproxy 返回固定俱乐部资料 | 测试账号 | 搜索响应与俱乐部资料 |
| 我的 tab | 底部 `settings-tab` | 测试账号 | 资产余额 |
| 加入房间弹窗 | 私人局 tab → `personal-house-join`（仅 UI，不加入） | 测试账号 | |
| 私人局详情 | 私人局 tab → `personal-house-create` | 测试账号 | |
| 选玩法弹层 | 私人局详情 → `create-game-button`（不选玩法、不创建） | 测试账号 | |
| 建房表单 | 选玩法 → 经典德州表单首屏（等选玩法弹层关闭后截，不点创建） | 测试账号 | 余额、房间名 |
| 建房表单-炸金花 | 选玩法 → 炸金花表单首屏（等选玩法弹层关闭后截，不点创建） | 测试账号 | 余额、房间名 |
| 建房表单-短牌 | 选玩法 → 短牌表单首屏（等选玩法弹层关闭后截，不点创建） | 测试账号 | 余额、房间名 |
| 德州开局前牌桌 | 真实创建私人德州房 → 进入等待牌桌 → 截图桌面及菜单、牌型、主题、设置、带入、续费、排行、空牌谱、聊天、带入申请；另建开启升盲的房间截图等待牌桌及升盲详情 → 分别解散本次房间 | 测试账号 | 房号、房间名、昵称、钻石余额 |
| 拼三张牌桌 | 真实创建私人拼三张房 → 等待牌桌和常用面板 18 张；独立房间回放闷牌、看牌、快捷/精确加注、比牌选择、对手操作、摊牌、结算 8 张 → 解散本次房间 | 独立拼三张测试账号 | 房号、房间名、余额、延迟 |
| 大厅匹配区 | 登录大厅滚动至 `match-game-room-group`（不点开始匹配） | 测试账号 | |
| 个人资料 | 我的 tab → 头像区（`user-info-button`） | 测试账号 | |
| 编辑昵称 | 个人资料 → `profile-item-0`（仅表单首屏，不提交） | 测试账号 | 昵称输入框 |
| 编辑签名 | 个人资料 → `profile-item-3`（仅表单首屏，不提交） | 测试账号 | 签名输入框 |
| 账号安全 | 我的 tab → `account-security` | 测试账号 | |
| 账号安全-绑手机 | 账号安全 → `account-security-item-0`（无手机账号） | 测试账号 | |
| 账号安全-绑邮箱 | 账号安全 → `account-security-item-1`（无邮箱账号） | 测试账号 | |
| 账号安全-改密 | 账号安全 → `account-security-item-2`（已有密码） | 测试账号 | |
| 账号安全-注销首屏 | 账号安全 → `account-security-item-3`（不点下一步） | 测试账号 | |
| 等级 | 我的 tab → `user-level` | 测试账号 | |
| 商城 | 我的 tab → `mall` | 测试账号 | 金币/钻石余额 |
| 钱包流水 | 商城 → `currency-transaction-record-button`，覆盖金币与钻石页签及切换往返 | 测试账号 | mitmproxy 为本轮账号提供每种币种四条固定收支，逐条核对后截图 |
| 购买记录 | 我的 tab → `purchase-history`（空态） | 测试账号 | 列表头版本号 |
| 游戏记录 | 我的 tab → `game-record`（空态） | 测试账号 | |
| 礼品卡 | 我的 tab → `gift-card` | 测试账号 | |
| 礼品卡-兑换 | 礼品卡 → `exchange-gift-card-button`（表单首屏，不提交） | 测试账号 | |
| 礼品卡-已过期 | 礼品卡 → `expired-gift-card-tab`（空态） | 测试账号 | |
| 创建俱乐部 | 我的 tab → `create-club`（仅表单页，不提交） | 测试账号 | |
| FAQ | 我的 tab → `faq` | 测试账号 | |
| FAQ 详情 | FAQ → `faq-item-share_laiwan` | 测试账号 | |
| 联系我们 | 我的 tab → `contact-us` | 测试账号 | |
| 分享 | 我的 tab → `share-app` | 测试账号 | |
| 官网列表 | 我的 tab → `official-site` | 测试账号 | |
| 下载帮助 | 我的 tab → `download-help` | 测试账号 | |
| 下载帮助-苹果 | 下载帮助 → `apple-button` | 测试账号 | |
| 下载帮助-安卓 | 下载帮助 → `android-button` | 测试账号 | |
| 下载帮助-H5 | 下载帮助 → `h5-button` | 测试账号 | |
| 下载帮助-官网 | 下载帮助 → `official_website-button` | 测试账号 | |
| 关于来玩 | 我的 tab → `about-laiwan` | 测试账号 | 版本号、服务器编号 |
| 应用管理 | 我的 tab → `application-management` | 测试账号 | |
| 俱乐部通知 | 我的 tab → `club-notifications`（空态） | 测试账号 | |
| Telegram 频道 | 我的 tab → `telegram-channel` | 测试账号 | |
| 语言设置 | 应用管理 → `language` | 测试账号 | |

视口：**desktop (1440×900)** 与 **mobile (375×812)**。应用在 desktop 也是居中窄列布局，
**纯静态子页（消息二级页/个人资料/编辑昵称·签名/账号安全及其绑手机·绑邮箱·改密·注销首屏/等级/购买记录/
游戏记录/礼品卡及其兑换·已过期/钱包流水/创建俱乐部/FAQ/FAQ 详情/联系我们/分享/官网列表/
下载帮助及其子页/关于/应用管理/俱乐部通知/Telegram/语言设置/忘记密码及其邮箱·短信表单/
手机号登录/选区号/用户协议/隐私政策）只保留 mobile 视口**，
其余页面覆盖双视口（对应 `cases/<功能>/scenarios.ts` 的 `viewports` 字段控制）。

主干新增德州状态的 198 张三语言基准与本次战绩的 372 张基准均纳入执行清单。

- 全量（`VISUAL_LOCALES=all`）= 每语言 **478 张**，三语言共 **1434 张**（420 个场景）
- 默认仅简中 = **478 张**（140 个场景）
- 核心范围（`VISUAL_SCOPE=core`）= 简中 **412 张**（74 个场景）
  （大厅、未登录私人局、登录首页、用户名登录、未登录俱乐部、游客牌局登录提示、搜索登录提示、登录后大厅/消息/私人局/俱乐部/我的/商城）

钱包流水的原金币截图名称保持不变，另增 `signed_in_currency_transaction_diamond` 钻石截图。
两种场景均在首次导航前选择 `wallet-populated`，只匹配本轮真实登录账号的
`GET /v11/wallet/{userId}/currency/{coin,diamond}/statement`。固定数据位于
`../e2e/mitmproxy/data/wallet-statements.json`，不修改服务端资产；登录、初始化、钱包余额和其他请求继续透传。
场景固定 `Asia/Shanghai` 时区，在点击前监听确切响应，核对 HTTP 与业务成功、币种、四条收支及代理命中，
再逐条验证当前列表内的金额、余额、日期、本地化备注和房间标识均完整可见。
金币与钻石切换往返后再次校验，防止非活动列表的残留内容或空容器进入基准。
页面限宽辅助函数保留钱包双页轨道的原有宽度，避免第二页随轨道平移后被截图准备逻辑裁空。
独立的 `wallet-empty` 夹具及 Python 空态验证继续保留；本次不改变应用无流水时的展示。

### 易变内容固定填充（不用隐藏遮罩）

会随时间/发版变化的内容在截图前**替换为固定值**（内容仍可读，方便直接查看页面）：

- 用户资产余额（`[data-testid$="-balance-text"]`）→ `12345`
- 建房表单默认房间名（`[data-testid="room-name-input"]`）→ `TestRoom`
- 版本号（关于页、购买记录列表头）→ `0.0.0`
- 关于页服务器编号（测速选出的最快节点，每次运行可能不同）→ `0`
- 编辑昵称/签名输入框预填值（随测试账号资料变化）→ `TestNickname` / `TestBio`

在对应 `cases/<功能>/scenarios.ts` 页面的 `fixedTexts` 配置。仅「出现与否本身不定」的元素
（如关于页「有新版本」提示）才用 `hideSelectors`（display:none 摘除）。

暂不覆盖的页面及原因：

- 第二账号加入房间及创建俱乐部的**提交**流程：会改动 staging 数据；德州建房场景会精确解散本次房间
- 忘记密码后续流程：需要真实邮箱/短信验证码
- 账号安全验证码输入、真正改密/注销提交：会改动 staging 账号（绑手机/邮箱/改密/注销仅截表单或提示首屏）
- 俱乐部详情/成员：依赖俱乐部数据（测试账号为空；club API 已 mock 空列表）
- 拼三张滑杆加注等无法通过 UI 到达的界面及本轮未覆盖范围见[拼三张覆盖清单](cases/zhajinhua/COVERAGE.md)
- 德州猜牌记录等当前无法通过 UI 到达的源码界面，原因见[德州覆盖清单](cases/texas-holdem/COVERAGE.md)；RTC 实时音视频已下线，文本和语音消息覆盖继续保留
- MatchTexasHoldem 独立匹配页：需浮动匹配态才能进入；大厅内嵌匹配区已覆盖

### 登录态如何实现（分片采集 + 逐场景注入）

- 每次运行开头及长轮次的分片边界由 `src/captureAuthState.ts`（`run-visual.ts`
  调起）按需重新登录：
  走真实 UI「大厅登录 → 用户名或邮箱登录」，然后把整份 localStorage
  存到 `visual/auth-state.json`（gitignore，语言键已剔除）
- 之后每个登录场景由 `src/support/pageSetup.ts` 直接注入该登录态，
  启动即已登录，**不再逐场景走 UI 登录**（每场景省 30-60s，并消除登录偶发失败）
- 注入失效（token 过期、staging 清零）时场景会明确失败，不在并行 worker 内
  回退 UI 登录，避免同一账号重复签发 token 后让其它场景的 token 失效
- 登录走真实 UI 和接口，账号必须已存在。Python 视觉环境边界拒绝自动注册，
  不伪造“用户名已存在”或登录成功；缺失账号明确失败。
  凭据沿用 `VISUAL_TEST_USERNAME` / `VISUAL_TEST_PASSWORD`，可用
  `VISUAL_USERNAME` / `VISUAL_PASSWORD` 覆盖。截图差异必须调查，不自动更新基准。
- 所有场景（含未登录）统一写入固定 `VISUAL_DEVICE_ID` 到
  `localStorage['deviceId']`：随机 deviceId 会让启动期设备注册回调在点击后
  触发导航重置，杀掉刚打开的登录 modal
- 仅俱乐部空态场景固定 `/v10/club?user_id=` 为空；其他场景不掩盖真实失败。
  `/v10/clubs` 只有虚拟 ID 批次由对应 addon 处理。
- 代理元数据和健康检查保留真实响应；应用、牌桌和登录态采集均由应用动态选线。
  节点故障只在专门的异常用例中注入；正常视觉场景不固定节点或伪造可用状态。
- 大厅可用版本、公共牌局、私人房归属和维护提醒使用真实接口；故障场景才注入错误。
- 视觉环境仅将国家码接口固定为 `86`，由应用自行缓存；不再直接写区号 localStorage。
  语言、设备身份、引导完成标记及本轮真实登录缓存仍属浏览器环境准备，分类见网络夹具清单。

## 从本机运行线上测试

只需要 Docker，无需下载或构建应用：

```bash
cd visual
pnpm run test          # 简中 478 张
pnpm run test:all      # 全部语言 1434 张
pnpm run test:locales  # 繁中与英文
pnpm run reference    # 在 Linux 重建线上基准，需审核差异
pnpm run approve      # reference 的兼容别名；仍需选择场景并逐图审核
pnpm run report       # 查看报告
pnpm run lint         # 检查仓库代码文件不超过 400 行
```

Docker 只挂载测试仓库。`VISUAL_BASE_URL` 默认为线上地址，仅允许已部署的来玩 staging 域名。
`VISUAL_USERNAME` / `VISUAL_PASSWORD` 可覆盖已有测试账号，不要与其他正在运行的测试共用账号。
牌桌真实建房要求测试账号至少有 10 钻；不足时用 `TESTING_API_TOKEN` 将该 staging 测试账号设为 60 钻。
CI 从同名 Secret 注入，密钥不进入浏览器。截图后只解散本次创建响应返回的 UUID。
本机查看报告前执行 `pnpm install --frozen-lockfile`；`serve` 依赖仅供报告预览使用。

### 只跑部分场景

`VISUAL_FILTER` 用正则匹配场景 label，随后按选中的完整 label 精确筛选 Playwright 用例；
功能目录名不会影响匹配：

场景 label 格式为 `{locale}_{viewport}_{page}`（如 `zh-Hans_desktop_hall`），
按「语言 → 视口 → 页面」生成。

```bash
cd visual && VISUAL_FILTER=signed_in pnpm run test           # 只跑登录后场景
cd visual && VISUAL_FILTER='zh-Hans_.*_hall$' pnpm run test  # 只跑简中大厅
cd visual && VISUAL_FILTER=zh-Hans_desktop pnpm run test     # 只跑简中桌面端
```

### 串行、分片与重试

- 每个任务固定一个 worker，桌面和手机顺序执行；CI 各语言使用不同账号，可同时执行。
- 同账号同时创建相同配置的 `TestRoom` 会触发 staging 的重复牌局限制；
  本机并行任务应使用根目录账号池启动脚本，为各任务分配不同账号。
- 同一账号再次登录会作废旧凭据，即使 deviceId 相同也如此。CI 使用 100 个专用账号，
  套件／语言矩阵的九个任务各用一个账号；跨工作流以 `h5-staging-account-<用户名>` 互斥。
  不同账号可并行，选中同一账号的任务排队；本机账号池与 CI 账号池分开。
- test/reference 均按语言分片，每批默认最多 3 个场景；拆分后每种语言的应用
  全量为 36 批、核心为 15 批，德州为 7 批、拼三张为 2 批。分片之间重新采集登录态，
  场景只注入已有缓存，不自行回退登录。
- `VISUAL_TEST_SHARDS` / `VISUAL_REFERENCE_SHARDS` 可调整批数（1–80）；
  `VISUAL_REFERENCE_START_SHARD` 可从指定分片恢复 reference。
- 每批使用新的浏览器进程释放资源；无需重启任何应用服务器。
- 截图前校验图片已加载，缺图会明确失败。普通比较零重试，不创建或修改基准。
- `reference-host.sh` 的锁阻止本机两轮 reference 同时运行；它不替代跨机器的账号协调。

## 语言过滤

环境变量 `VISUAL_LOCALES`：

| 值 | 用途 |
| --- | --- |
| `zh-Hans`（默认） | 本地单语言检查（478 张） |
| `zh-Hant,en` | 仅非简中语言 |
| `all` | 全量 1434 张（GitHub Actions 默认范围） |

环境变量 `VISUAL_SCOPE`：

| 值 | 用途 |
| --- | --- |
| `full`（默认） | 运行完整页面集合；未设置时也使用此范围 |
| `core` | 核心页面及本轮新增页面；简中共 412 张 |

## CI

[视觉工作流](../.github/workflows/visual.yml) 在视觉相关 PR、`master` 代码合入和应用部署调用时，
均访问线上并检查三种语言的完整场景，共 1434 张截图。部署记录单独推送到 `master` 时，
由部署工作流调用画面测试，避免同一部署重复运行；仓库没有定时画面任务。
CI 按「应用 app」「德州 texas」「拼三张 zhajinhua」和三种语言拆为九个独立任务并行执行。
应用每种语言覆盖 237 张，德州每种语言覆盖 190 张，拼三张覆盖 52 张，各任务在运行摘要中记录失败信息。
不需要应用仓库 deploy key、Freshchat 构建配置或应用依赖。
手动触发可用 `suite` 选择 `all`、`app`、`texas` 或 `zhajinhua`，只重跑所需部分。
手动 `mode=reference` 在 Linux 中验证基准生成，任务日志列出候选变更。
`filter` 应选择已经确认需要更新的场景。所有套件均重采所选画面，
包括容差内的预期文案变化，不再需要额外刷新开关。生成新图片时跳过依赖已有图片的完整性检查。
只有确认属于预期应用变化才能采集；逐图核对实际图和差异，审核后再独立运行 compare。
人工审查时检出同一提交，按[应用部署联动](../README.md#应用部署联动)准备相同 H5 Release，
在与 CI 相同的 Linux Playwright 环境运行对应命令并查看本机文件。
静态基准使用 `VISUAL_SUITE`、`VISUAL_LOCALES` 和 `VISUAL_FILTER` 选定场景，再执行
`node ../scripts/with-release-web-server.mjs pnpm exec tsx run-visual.ts reference`。
动画候选按工作流设置 `VISUAL_SUITE` 和 `ANIMATION_PART`，执行
`node ../scripts/with-release-web-server.mjs pnpm run test:animations:ci --update-snapshots`，
随后用同一命令的 `--repeat-each=3` 替代 `--update-snapshots` 验证。
人工审查通过后提交基准，再运行比较。
类型检查和场景配置测试只在简中应用任务运行一次（仅跑某个玩法时由其简中任务执行）；
浏览器辅助测试属于应用，只在简中应用任务运行；
本机运行比较或采集仍会执行浏览器辅助测试。`approve` 仅映射到 `reference`，
不会自动筛选上轮失败场景；需要 `VISUAL_FILTER` 明确选择范围。
结果反映运行时已部署版本，不代表测试仓库提交已部署到应用。

失败时查看任务摘要和日志。需要 HTML 报告及截图时，在 Linux 环境复现并检查本机输出。网络 trace 保持关闭。
每种语言、视口和业务状态只保留当前基准；磁盘图片与场景清单逐项一致，旧版本由 Git 历史保存。
德州通过 mitmproxy 回放固定牌局和弹窗数据，所有入口仍由实际 UI 点击打开。
覆盖清单、协议和当前源码限制见 [COVERAGE.md](cases/texas-holdem/COVERAGE.md)。
服务端房间保持等待状态，回放房间的操作 RPC 被代理隔离，每例精确解散本次真实创建的房间。

### 分别运行与账号隔离

```bash
cd visual
pnpm run test:app                 # 简中应用页面
pnpm run test:texas               # 简中真实德州牌桌
pnpm run test:zhajinhua           # 简中拼三张牌桌
VISUAL_SUITE=texas pnpm run test:all # 德州三种语言
```

`VISUAL_SUITE` 默认为 `all`，保留完整本机测试入口。按功能组划分用例，
应用的德州建房表单仍属 `app`，进入真实牌桌的用例分别属 `texas` 和 `zhajinhua`；
`VISUAL_SCOPE`、语言和 label 过滤可与它叠加使用。
`all` 会分别启动 App、德州、拼三张子进程，各自采集登录态；App 的登录采集也保持直连。

应用默认账号为 `laiwanvisual01`，单独的德州测试默认使用 `laiwanvisualtexas01`；
拼三张默认使用 `laiwanvisualzjh01`；三者沿用固定 staging 测试密码，随后通过 UI 登录复用账号。
账号应预先存在，登录态采集会阻断 UI 自动注册；缺失时明确失败。
确需新增账号时使用既有 E2E 的 `createTestingAccount` 和 `TESTING_API_TOKEN` 一次性注册，
在 PRD 登记后复用；管理 token 不发送给浏览器。
牌桌账号余额不足时允许为本轮使用的这三个固定账号或 GitHub Actions 专用池账号通过 `TESTING_API_TOKEN`
补钻，任意自定义账号不会自动补钻；新建房间仍在用例结束时解散。
CI 从 `CLRN_CI_TEST_ACCOUNTS_V3` Secret 为每个任务注入 `VISUAL_USERNAME` / `VISUAL_PASSWORD`，
使用 100 个 CI 专用账号。旧 `VISUAL_TEXAS_*` / `VISUAL_ZHAJINHUA_*` CI 覆盖配置不再使用。
本机覆盖凭据仍用 `VISUAL_USERNAME` / `VISUAL_PASSWORD`。
账号页中的昵称、展示用户名和注册日期固定为既有视觉基准值，避免账号池轮转改变截图；
真实会话、认证缓存和受保护接口仍属于本轮分配的账号。

登录采集通过 `tsx` 运行，注入浏览器的脚本必须能独立序列化；
`src/support/pageSetup.test.ts` 在独立执行环境检查语言固定和禁动画脚本，
防止编译器的 `__name` 助手导致 Linux 的 `en-US@posix` 修正失效。
账户校验和钱包/入房请求失败使用固定安全模板，保留阶段、方法、operation、逻辑来源及真实状态；
无响应时明确不可得，不复制原始异常、Call log、认证信息或服务端正文。详见
[请求失败诊断](../scripts/request-diagnostics.md)。

## 工作原理

1. Playwright 容器访问 `VISUAL_BASE_URL` 指定的已部署前端。
2. 登录态采集器通过真实 UI 登录，并用只读账户接口验证凭据。
3. 各场景注入语言、设备标识及已采集的登录态，再按实际导航进入目标页面。
4. `preparePage` 完成稳定化后与基准图比较，最多允许 0.5% 差异像素。
   全部 Web 入口、有效面积及颜色容差见[图片比较统一规则](screenshotComparison.md)。

视觉测试仍保留现有的接口 mock 和固定文本填充，用于稳定余额、房间列表、国家码等截图内容；
它验证指定构建的视觉表现。真实认证行为由 `e2e/cases/auth-002*` 和 `auth-003*` 检查。
`tests/preparePage.spec.ts` 与 `tests/authValidation.spec.ts` 检查测试工具自身的 DOM/HTTP fixture，不启动应用开发环境。

### WebP 图片与商城预览覆盖范围

`ensureLocalImagesLoaded` 按同源图片的实际解码尺寸检查加载结果，不限制文件扩展名。
`tests/preparePage.spec.ts` 覆盖有效 WebP、WebP 返回 404、HTTP 200 但内容损坏，以及原有 PNG 缺失情况。
这些属于测试工具回归，不代表商城预览页的三张图片已通过线上端到端验证。
页面资源使用 WebP 不影响 Playwright 截图基准格式；基准仍保留 PNG，不因格式转换批量更新。

2026-10-14 在 staging 构建 `0e028b8c2c4fa6e965fbed6036e2c525d57529c1`
（[应用图片优化 PR #7010](https://github.com/kevinanew/laiwan_react_native/pull/7010)）验证：
设置页的商城入口仍打开旧商城；桌面和手机浏览器访问 `/mall/preview` 完成初始化后均进入大厅。
现有 `signed_in_mall` 视觉场景和 `SETTINGS-011` 分类用例因此不覆盖 `MallPreviewScreen`。
待应用提供真实可达入口后，再补金币、钻石、礼品卡分类的页面用例，以及三张 WebP 的加载和视觉检查；
不能通过注入导航状态或跳过初始化来宣称已有页面覆盖。

### 测试与应用代码隔离

visual 专用的认证校验、mock、等待、重试、稳定化及截图判定逻辑必须保留在
`visual/`，不得为视觉测试向应用业务代码增加测试状态、测试组件或视觉测试专用分支。

### 实时音视频下线后的建房基准（#140）

固定应用构建为 `4f62107cdc2f69b40223bb5c6406f587545601a7`，Release 为
`web-staging-200003201-4f62107cdc2f`，构建包 SHA-256 为
`1056ed87a4c4b3efd8981cd5a2574865be3788bc56f3282c36b564dab5ae0feb`。
三语言的 `mobile-signed-in-create-room-advanced-texas.png` 和
`mobile-signed-in-create-room-advanced-six-plus.png` 同步移除视频开关后的真实画面。
下线使内容高度和滚动取景变化，审核范围包含高级设置标题、座位数、四个消息开关、
回合时长滑杆和底部建房按钮；不恢复 RTC，也不改变像素容差。

德州及短牌共用高级设置，六张旧基准均保留了视频行。牌桌静态、动画及网络夹具没有 RTC 操作预期，
继续保留文本聊天、语音弹窗和语音消息历史覆盖。普通静态准备中的背景视频稳定化与 RTC 无关。
`cases/private-room/advancedReadiness.ts` 在德州和短牌截图前验证完整取景及消息控件，
`tests/advancedRoomReadiness.spec.ts` 覆盖正常画面、RTC 回归、消息控件缺失和滚动裁切的拒绝路径。
繁体桌面 `signed_in_texas_controls` 的牌桌初始化超时是独立问题，本次不更新其基准。

2026-11-11 在 Linux amd64 / Playwright 1.61.1 上重新采集并逐图审核上述六张基准，
随后以禁止更新基准的方式比较，六项全部通过。相关回归仅运行英文移动端牌桌面板两项、
移动端及桌面端社交动画两项、高级设置检查五项，以及场景注册和基准目录两项 Node 测试，均通过；
未运行完整测试集，未改动牌桌或动画基准。修改文件的 ESLint 和 visual TypeScript 检查通过。

### 俱乐部分页与游客登录横幅

俱乐部使用横向分页轨道；手机上两页总宽度为 750 像素，展示第二页时平移 375 像素。
`lockPageWidth` 只在页面边界限制该区域，不向 `club-tab-screen` 内部追加限宽或裁切，
避免把第二页的登录横幅和背景裁掉。其他页面与扑克牌精灵图仍沿用原有规则。
同一轨道也承载已登录的俱乐部空态，包含创建和加入入口；“更多”弹层后方保留该页面，
因此这些手机基准也需要按真实内容更新，不能继续接受原先的空白背景。

游客场景在全部稳定化步骤之后，由 `cases/club/guestReadiness.ts` 核对俱乐部活动页签内
唯一的登录横幅及图片完整位于可见区域，并确认图片成功解码。只找到页面外壳或其他
页面残留的横幅不能视为就绪。`tests/guestClubReadiness.spec.ts` 使用真实浏览器覆盖
手机、桌面、游客及已登录内容的双页轨道，以及裁切、缺少横幅和图片损坏的拒绝路径。

此问题已在应用发布包 `c451f743aad61ddfc5b7125e8479241c3ec1bb44` 完成限宽前后对照：
正常应用可显示横幅并打开登录选项，旧截图限宽操作造成空白，因此只修复本测试仓库。
Android、iOS 已有基准均显示横幅；这不代表其最新构建已完成原生回归，需操作者另行安排。

2026-10-25 使用固定 Release `web-staging-200000901-c451f743aad6`，在
`mcr.microsoft.com/playwright:v1.61.1-jammy` 的 Linux amd64 环境采集并审查三张
手机游客俱乐部基准；三语言、双视口的六项截图比较随后全部通过，桌面基准保持不变。
2026-10-26 对同根因的已登录首页和“更多”背景追加采集并逐图审查六张手机基准。
九张更新均来自上述固定发布包，未更新牌局、搜索或其他场景。
已登录首页及“更多”的三语言、双视口十二项比较全部通过；简体手机的牌局与搜索
页面比较也通过。连同游客六项，共完成二十项定向截图比较，未执行全量视觉回归。

## 排障

- 失败场景保留实际截图和差异图，使用 `pnpm run report` 查看 HTML 报告
- 引擎会把页面报错打进日志；就绪等待超时会输出 `DEBUG (...) >` 现场信息
  （可见文案、testid 列表等）
- 出现「分片登录态未生效」说明 staging 清零或 token 提前失效；重新运行即可，
  入口会重新采集登录态，场景自身不会并发登录并作废其它 worker 的 token
- `reference` 失败时**不要**直接提交生成的基准图，先看日志确认所有场景成功
- 强制中断真实建房用例后，保留 `test-results/**/created-room.json` 中的创建记录，
  先核实并解散本轮 UUID，再重跑；新一轮 Playwright 会清空结果目录。
  用例退出时优先直连解散房间，然后释放代理并关闭浏览器。
- 牌桌账号已有私人房时，页面不会出现 `create-game-button`，建房用例会失败。
  核实房间来源后清理，或通过 `VISUAL_USERNAME` / `VISUAL_PASSWORD` 使用空闲测试账号；
  用例只解散自身创建的 UUID，不自动删除账号中原有的房间。
- **页内点击导航必须走对应 `cases/<功能>/scenarios.ts` 的 `navClickTestIds`**（截图前执行）；
  不要改成截图流程末尾点击——打开的登录 modal 会被随即卸载，且极难排查

## 文件说明

| 路径 | 说明 |
| --- | --- |
| `scenarios.ts` | 语言、视口、范围过滤及场景矩阵 |
| `scenarioTypes.ts` | 场景类型与固定文本规则 |
| `cases/<功能>/scenarios.ts` | 对应功能的页面入口、导航和就绪条件 |
| `cases/<功能>/<功能>.spec.ts` | 对应功能的参数化用例 |
| `cases/<功能>/snapshots/` | 与用例放在一起的基准图（提交到 Git） |
| `cases/runScenario.ts` | 各功能共用的截图执行流程 |
| `playwright.config.ts` | Playwright 配置（阈值、串行执行） |
| `src/support/` | context 设置 / 页面准备 / 登录流程 |
| `cases/texas-holdem/proxy.ts`、`mitmproxy/` | 德州独立代理 fixture、HTTP 数据与 WebSocket 回放 |
| `cases/zhajinhua/proxy.ts`、`mitmproxy/` | 拼三张独立 HTTP 选址、资料夹具与 WebSocket 回放 |
| `src/captureAuthState.ts` | 运行开头的一次性登录态采集 |
| `run-visual.ts` | Docker/CI 入口（test / reference；approve 为兼容别名） |
| `../lint-lines.mjs` | 仓库代码文件 400 行上限，CI 会执行 |

## 统一截图浏览

页面、动画与素材截图统一使用 [来玩截图中心](https://github.com/ac-gp/laiwan_screenshot)。
在 `~/github/kevinanew/laiwan_screenshot` 运行 `bun start`，浏览器打开服务电脑的
`http://局域网IP:53127`。查看器直接读取本仓库和 CLRN-AZ 的已有图片，无需生成画廊。

原画廊和专用查看器测试已迁出；截图采集、基准图、视觉比较及 Playwright 失败报告继续在本仓库维护。
场景基准完整性仍由 `snapshotLocations.test.ts` 验证。查看器收录图片不代表最新构建通过回归。

功能回归与截图采集共用默认账号，必须串行运行；功能测试用
`cd e2e && npm run test:functional:existing` 可排除所有注册和创建场景。
