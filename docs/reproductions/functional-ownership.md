# 功能测试按变更筛选时的 Git 所有权错误

关联 Issue：https://github.com/kevinanew/clrn/issues/258

在 CLRN master e658b33fa657b9a95762e59b98c80f111ed5e4fc 上复现。功能测试容器的实际失败参见 [PR #257 的 functional job](https://github.com/kevinanew/clrn/actions/runs/51195479610/job/158127416784)。

安装 e2e 锁定的 Playwright 1.59.1 及仓库 Python 开发依赖后，从仓库根目录运行：

```sh
npm ci --prefix e2e
uv venv --python 3.12.12 .venv
uv pip install --python .venv/bin/python -r requirements-dev.txt
.venv/bin/python docs/reproductions/functional-ownership.py
```

入口从实际 `.github/workflows/functional.yml` 的功能测试步骤读取 Git 环境配置，通过 Git 的 `GIT_TEST_ASSUME_DIFFERENT_OWNER=1` 模拟 CI 容器中不同的检出目录所有者，同时隔离本机全局和系统 Git 信任配置。构造一份独立的临时未跟踪用例，通过原有功能测试 npm 入口和 Playwright `--only-changed=HEAD --list` 验证能否发现变更后的测试文件。临时用例在 desktop/mobile 两个既有项目中各匹配一次，进程结束后清理；无账号、浏览器操作或业务 API 请求。

修复前实际退出码 1，Playwright 输出：

```text
Listing tests:
Total: 0 tests in 0 files

Error: Cannot detect changed files for --only-changed mode:
git ls-files --others --exclude-standard

fatal: detected dubious ownership in repository at '<checkout>'
```

期望退出码 0，并列出两个项目中各一项测试（`Total: 2 tests in 1 file`）。本独立入口仅证明 Playwright 可发现变更文件；仍需真实 PR 的 `--only-changed` 功能用例在固定 H5 Release 上运行通过。预期失败的复现入口不进入默认测试集合。
