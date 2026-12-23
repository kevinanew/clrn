# 来玩 H5 E2E

Release 构建及正式站可用性的 Playwright 端到端测试位于 [e2e/](e2e/README.md)，弱网故障由 mitmproxy 注入。GitHub Actions 在正常 PR、master push 和手动触发时运行完整测试，结果见仓库的 Actions 页面。

## 应用部署联动

`laiwan_react_native` 的 `master` 完成 staging Web 部署后，先把已清除源码映射的
`web-staging.tar.gz` 与 `build-info.json` 上传到本仓库的 H5 Staging Release，核对
附件大小和 SHA-256 后公开，再向本仓库 `master` 提交 `deployments/staging.json`。
记录包含 `environment: "staging"`、`sha`（40 位应用提交编号）、`deployed_at`（部署时间）
和 `artifact`（Release 标签、地址、包名、大小、SHA-256）。文件由发布流水线创建。
`.github/workflows/staging-deployment.yml` 先核对 Release 附件摘要，再调用五组工作流：
站点与弱网、现有账号功能、交互与 Freshchat、三语言全量视觉、动画。
创建账号、俱乐部和牌局的手动范围保持原入口。每次 `master` push，无论代码、文档、部署记录或混合变更，
均由上述入口协调五组回归一次；正常 PR 也运行五组回归。非 master 分支 push 保留端到端、功能和交互回归。
触发矩阵、提交信息规则与最新 SHA 的 Actions 核对命令见 [提交前检查](docs/pre-commit.md)。

每轮先从触发提交的 `deployments/staging.json` 固定 Release 标签、完整应用提交、附件大小和 SHA-256，
再把完整记录传给五组测试。每个任务下载该 Release 的 `web-staging.tar.gz` 和 `build-info.json`，
计算实际字节摘要、核对构建信息和 `index.html` 版本后，解包到独立临时目录。不会重新构建应用，
也不会在排队或重跑时读取 master 最新记录或“最新 Release”。

`scripts/with-release-web-server.mjs` 在测试命令执行期间监听 `127.0.0.1` 随机端口，
把同一地址传给登录态采集、Playwright 和截图分片；命令结束或取消后关闭服务器。
视觉、动画、功能、交互和 Staging 冒烟均访问本轮构建；正式站可用性检查继续访问正式域名。
代码 push、拉取请求和手动运行使用各自检出提交里的发布记录。下载或版本校验失败会终止任务，
不会回退共享 Staging 页面。每个任务的运行摘要记录 Release 标签、应用提交和摘要。

五组工作流共用发布运行编号，账号锁继续防止跨运行使用同一账号。
部署入口保留 `cancel-in-progress: false` 和 `queue: max`：最多允许 100 个待运行任务，
超过 GitHub 的队列上限会取消额外任务，需要检查并重跑，不能视为已验证。
上传之前检查 CLRN master 当前提交的全部 push 工作流；失败阻止上传，运行中或尚无记录允许继续。
每次成功上传后均写入发布记录并触发测试，不再因上一轮尚未完成而跳过新版本。
应用仓库不等待本轮回归完成，部署、检查、上传、触发的顺序保持不变。

前端包的版本相互隔离，账号、登录、房间、WebSocket 和 Freshchat 仍依赖 Staging 后端及第三方服务。
后端变更或共享数据冲突仍可能影响结果，不能据此取消账号锁或用测试开关跳过正常初始化。
本地浏览器入口是 HTTP 回环地址，CI 保持原有 Linux 浏览器和字体版本。
需要验证线上域名、证书或部署状态时应单独运行站点冒烟。

本地检查需要 Node.js 24、Python 3.12 或更新版本和 uv。手动下载构建可运行
`node scripts/prepare-release-web.mjs`；按输出设置 `CLRN_RELEASE_WEB_ROOT`、
`CLRN_EXPECTED_APPLICATION_COMMIT` 和 `CLRN_RELEASE_TAG` 后，在测试目录用
`node ../scripts/with-release-web-server.mjs <原测试命令>` 启动本轮服务器。
访问私有附件时给准备命令传入 `GITHUB_TOKEN`；测试命令无需继承该凭据。

应用仓库 Woodpecker 使用 `clrn_contents_token`（需本仓库 Contents 读写、Actions 读取权限）。
附件核验变更需在应用仓库的 H5 Release 上传流程合入并完成一次部署后合入。
该联动覆盖 staging Web，测试失败时已发布的应用不会自动回滚。

2026-10-14 本机验收：全仓检查及 95 项本机单元测试通过；真实站点版本为
`0e028b8c2c4fa6e965fbed6036e2c525d57529c1`，尚不能代表应用最新提交的结果。
下面记录 `/usr/bin/time -l` 的整条命令耗时和最大驻留内存，内存不是并行进程树的总和。

| 回归范围 | 结果 | 耗时 | 最大驻留内存 |
| --- | --- | --- | --- |
| 站点与弱网 | 50 项通过，显式核对 staging 版本 | 252 秒 | 222.5 MiB |
| 现有账号功能 | 106 项；金币入口 2 项已知预期失败，账号准备 1 项重试通过，其余通过 | 1399 秒 | 336.3 MiB |
| 桌面与触屏交互 | 14 项通过 | 174 秒 | 255.7 MiB |
| 真实 Freshchat | 2 项通过 | 59 秒 | 224.2 MiB |

首轮弱网测试因本机缺少 mitmproxy 失败，按现有 requirements 安装后完整复测通过。
核心视觉三组均通过，见 [Actions 运行记录](https://github.com/kevinanew/clrn/actions/runs/38527002219)。
视觉使用远端现有 master，以上结果不替代新联动工作流合入后的首次真实部署验收；
没有更新截图基准、跳过新增失败或修改金币入口的预期失败标记。

线上 Web 视觉回归及运行说明位于 [visual/](visual/README.md)。当前执行清单包含 1434 张截图；视觉相关合并请求和 `master` 代码合入后，自动测试将应用、德州和拼三张按三种语言拆成九个独立任务并行运行。不需要应用源码或本地开发服务。

集成、静态视觉和动画的网络夹具统一由 Python mitmproxy 提供，默认透传；TypeScript 只选择具名场景和断言结果。App 视觉与登录态采集也使用独立代理。玩法、战绩和俱乐部专用 addon 保留各自的实体归属及写操作隔离，共用进程、证书和控制客户端；迁移清单见 [网络夹具](e2e/mitmproxy/README.md)。战绩覆盖新旧版、两种视口和三种语言，共 372 张截图，详见 [覆盖清单](visual/cases/game-record/COVERAGE.md)。德州截图里的 `0ms` 是固定文案，用于稳定截图；实际浏览器流量经过 `mitmdump`。

## 线上功能案例

CI 使用本轮 Release 的独立服务器；未配置 Release 的本地手动运行默认入口为 `https://h5.page.shafayouxi.org/`。新增案例统一用 TypeScript，
按 [案例维护约定](e2e/cases/README.md) 将说明与 `test.spec.ts` 放在同一个目录。
运行 `cd e2e && npm ci && npm run test:functional`，不需要应用源码或本地开发服务。

功能案例涵盖认证、游客门禁、大厅入口、消息、个人设置、建房配置和创建流程，
详细范围与已知缺口见 [功能线盘点](e2e/cases/COVERAGE.md)。
实测同一账号再次登录后旧凭据失效。CI 使用 100 个专用账号，每个任务按运行 ID 分配账号，只有选到同一账号的任务排队；视觉全量矩阵的九个套件／语言任务使用九个不同账号。

滚动、触屏交互及真实 Freshchat 客服回归统一位于 [e2e/interactions](e2e/INTERACTIONS.md)，
测试账号及权限统一见 [e2e/accounts.md](e2e/accounts.md)。

仓库根目录运行 `npm ci && npm run check` 检查全部代码，详见下方检查说明。

## 本机并行测试账号池

并行运行本机测试时，用账号池启动脚本为每轮任务分配独立的 staging 账号：

```sh
cd e2e
node ../scripts/with-test-account.mjs -- npm run test:functional:existing

cd ../visual
node ../scripts/with-test-account.mjs -- pnpm run test:ci
```

本机账号池已扩容至 **30 个独立账号**，保留原有 6 个、新增 24 个。
所有账号均通过真实注册、登录和会话校验，并各准备 60 钻供建房测试；
新增账号还通过实际钱包读取确认余额。
脚本自动设置功能测试、创建测试和视觉测试的用户名及密码。所有 clrn worktree
共用 Git 元数据目录里的账号池与占用锁；任务结束后释放账号，失败退出也释放。
每组测试都应通过该脚本启动，同一轮内部仍保持现有测试的登录与 worker 策略。

账号凭据只保存在 Git 元数据目录 `clrn-test-accounts/accounts.json`，不提交。
当前两组账号均使用独立的 16 位密码；H5 登录密码输入框上限为 19 位，测试凭据必须保持在此上限内。
可通过 `CLRN_TEST_ACCOUNT_POOL` 指定其他账号池文件；共用账号必须共用同一文件，
占用锁保存在其旁边的 `locks/`。池用完时明确报错，不复用正在被占用的账号。
进程被 SIGKILL 强制终止会留下占用锁，确认对应测试已结束后再删除该目录。
本机锁只协调本机任务。Web CI 清单包含 100 个专用账号，和本机池分开，避免跨机器登录冲突。
本机启动器会拒绝 CI 专用账号，即使通过自定义账号池文件传入也不能借用。

测试账号创建方式见相邻 PRD 的
[测试账号、余额与 Secret](https://github.com/kevinanew/laiwan_prd/blob/master/docs/API微服务开发规范.html#testing-data)：
使用 staging 专用测试注册接口，不受普通注册的 IP／设备限制；账号保留供后续测试复用。

验证账号分配与失败释放：`node --test scripts/with-test-account.test.mjs`。

仓库检查使用 Node.js 24.14.0、npm 11.9.0、Python 3.12.12、uv 0.11.32 和 pre-commit 4.6.0。
先安装 Node.js 和 [uv](https://docs.astral.sh/uv/getting-started/installation/)，再在仓库根目录执行：

```sh
npm ci
uv venv --python 3.12.12 .venv
uv pip install --python .venv/bin/python -r requirements-dev.txt
.venv/bin/pre-commit install
.venv/bin/pre-commit run --all-files
```

提交时检查全部源码、工作流、文件长度，以及根目录和 `visual/` 两份 TypeScript 配置。
安装同时接入 `commit-msg` hook，禁止通过提交信息跳过 CI。已有克隆也须重新运行安装命令。
根目录采用 ESNext，视觉子项目采用 CommonJS，必须同时通过，不能只检查其中一份。
hook 只检查，不自动修改文件；失败后修复、重新暂存并重试提交。每个新克隆都要安装 hook。
CI 使用相同版本的 `pre-commit` 独立执行全部检查，再运行本机单元测试；
真实账号、浏览器和线上截图测试仍由原有工作流执行，不放入提交 hook。
隔离环境、升级、卸载、部分暂存及失败处理见 [提交前检查](docs/pre-commit.md)。

`npm run lint` 检查根目录、`scripts/`、`e2e/`、`visual/` 中全部 JavaScript／TypeScript，函数、命名箭头函数、类及方法
必须有含有效说明的 TSDoc；已有参数必须写 `@param 参数名 - 说明`。
使用 `eslint-plugin-tsdoc` 校验格式，缺失注释、空注释、未知标签和不规范的
JSDoc 类型写法均会导致检查失败，警告也视为失败。
规则依据 [TSDoc 插件说明](https://tsdoc.org/pages/packages/eslint-plugin-tsdoc/)
及 [require-jsdoc 规则](https://github.com/gajus/eslint-plugin-jsdoc/blob/main/docs/rules/require-jsdoc.md)。

检查还包括全部 Python 的 Ruff 规则、全部 Shell 的 ShellCheck、GitHub Actions 的 actionlint 和 JavaScript／TypeScript 的 400 行上限。
复杂度、嵌套、循环/分层依赖、TS 网络响应伪造及新增重复也由同一入口阻止；
固定工具版本、初始测量、精确历史清单及迁移方法见 [静态质量门禁](quality/README.md)。
`npm run typecheck` 对全仓库 TypeScript 执行严格类型检查；`npm test` 自动收集全仓库 Node 单元测试。
依赖、虚拟环境及测试报告等生成文件不检查。线上 Playwright 案例由各自测试入口运行，静态检查和本机单元测试无需真实凭据。
actionlint 当前尚未识别 GitHub 已支持的 `concurrency.queue`，仅忽略这一条兼容性误报，其他工作流与内嵌 Shell 错误仍会失败。

GitHub Actions 在每次 push 和 PR 上运行同样的全仓库检查，包含 30 个任务的本机并发占用测试及 CI 账号分配验证。

## CI 专用账号池

公开清单 `scripts/ci-test-accounts.json` 的 `accounts` 仅维护本仓库使用的 100 个 Web CI 账号：原有 `clrnci26100901`–`clrnci26100930` 加上新增的 `clrnci261018001`–`clrnci261018070`。调度、凭据校验、视觉测试与本机隔离共用这一份清单。
Web 凭据由仓库 Actions Secret **`CLRN_CI_TEST_ACCOUNTS_V3`** 维护，结构为 `{ "accounts": [{ "username": "…", "password": "…", "status": "ready" }] }`，必须恰好包含这 100 个 Web 账号。Git 只保存公开账号名。
旧的 `CLRN_CI_TEST_ACCOUNTS` 和 `CLRN_CI_TEST_ACCOUNTS_V2` Secret 保持原内容，供旧分支及历史任务使用。新工作流拒绝旧 30 个账号或混入池外账号的凭据。
本机恢复备份为 Git 元数据目录中的 `clrn-test-accounts/ci-web-accounts-v3.json`，权限 0600。
2026-10-18 新增的 70 个账号均已通过真实注册、登录及钱包回读验证，初始准备 10000 金币和 60 钻石。

E2E、功能、交互与 Freshchat、视觉工作流先规划账号，再以 `h5-staging-account-<用户名>` 作为 job 并发组。
GitHub 在 job 开始前取得账号锁，任务的所有步骤结束后释放；`queue: max` 保留等待任务。
运行 ID 决定轮转起点，视觉套件与语言使用不同偏移。同一运行编号下，九个静态视觉任务、三个其他 Web 回归任务和七个动画回归任务共使用 19 个独立槽位，不会重复分配账号；账号轮转范围由 30 扩为 100，减少跨轮次碰撞；选中同一账号时仍需排队，分配器不会查询服务器在线状态。
不同账号的任务可以并行，实际任务数还受 GitHub runner 配额限制。缺少 Secret 或账号池不完整时直接失败。
Web 视觉矩阵优先创建德州、拼三张任务（包含本轮选中的全部语言），再创建其他业务任务，以减少长任务排在末尾的等待。动画应用拆成两组、德州三组、拼三张两组，仍对每组连续比较三次。实际启动仍受 runner 和账号锁可用性影响；任务顺序不改变账号槽位或并行机制。
同一账号的测试保持一个 worker，账号级锁覆盖任务全部步骤；静态检查和单元测试不占用真实账号，可以并行。
CI 凭据注入只允许在 `kevinanew/clrn` 执行；`laiwan_react_native` 的部署任务只通知 CLRN，不读取或登录这些账号。
禁止在主应用、其他仓库或人工调试中借用本仓库分区的 CI 账号。主应用需要真实登录测试时应使用自己的独立账号。
视觉任务按账号派生稳定的设备标识，登录态采集与场景使用相同标识，不同账号不再共用固定设备。
凭据注入为 `E2E_TEST_*`、`E2E_CREATION_*` 和 `VISUAL_*`；旧的 CI 自定义玩法账号变量不再使用。
测试账号在取得独占锁后、启动浏览器前统一设置并回读核对 10000 金币，避免普通案例触发低余额救济金提示。
本机分配器执行同一准备；失败立即停止。测试注册、金币准备和补钻使用既有 `TESTING_API_TOKEN`，仅在 Node 进程中调用。
准备时机和特殊余额案例约定见 [账号说明](e2e/accounts.md#测试开始前的金币准备)。

账号清单统一登记在 [PRD 账号池](https://github.com/kevinanew/laiwan_prd/blob/master/docs/测试与维护仓库.html#test-account-pool)，后续优先复用现有账号。

## Android Staging 视觉回归

原生安卓测试、下载脚本、模拟器工作流和全部 763 张截图基准位于 [albitsj/clrn-az 的 master](https://github.com/albitsj/clrn-az/tree/master)。新 Android Staging APK 由应用仓库的 GitHub Actions 发布到 [CLRN-AZ Releases](https://github.com/albitsj/clrn-az/releases)。主干 APK 校验通过后，发布流程更新 clrn-az 的 `deployments/staging.json` 触发安卓回归。H5 部署继续更新本仓库同名 JSON，H5 工作流只处理分支推送。
