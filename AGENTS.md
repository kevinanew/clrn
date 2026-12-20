# 开发约定

- 提交信息禁止包含 GitHub Actions 的跳过标记（包括标题、正文和 `skip-checks` trailer）；文档、说明和证据类提交同样执行正常 CI。
- 安装仓库的 `pre-commit` 和 `commit-msg` hook，按 [提交前检查](docs/pre-commit.md) 执行。已有克隆升级后重新安装。
- 合并判断以最新 HEAD 上实际运行的 CI 结果为准，不能使用旧提交或部分手动检查替代正常 CI；不得通过改写远端提交历史跳过 CI。
