"""复现功能测试步骤的 Git 工作区所有权检查，仅列举用例，不请求 Staging API。"""

import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import yaml


def main() -> int:
    """隔离本机 Git 信任配置并使用 CI 的实际步骤环境启动 Playwright。"""
    repo = Path(__file__).resolve().parents[2]
    workflow = yaml.safe_load((repo / ".github/workflows/functional.yml").read_text())
    step = next(
        item for item in workflow["jobs"]["functional"]["steps"]
        if item.get("name") == "运行线上 TypeScript 案例"
    )
    environment = {
        "PATH": os.environ["PATH"],
        "HOME": os.environ["HOME"],
        "GITHUB_WORKSPACE": str(repo),
        "GIT_TEST_ASSUME_DIFFERENT_OWNER": "1",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_NOSYSTEM": "1",
    }
    for name, value in step["env"].items():
        if name.startswith("GIT_CONFIG_"):
            environment[name] = str(value).replace("${{ github.workspace }}", str(repo))
    cases = repo / "e2e/cases"
    with TemporaryDirectory(prefix="ownership-reproduction-", dir=cases) as fixture:
        (Path(fixture) / "test.spec.ts").write_text(
            "import { test } from '@playwright/test';\n"
            "test('ownership fixture', () => {});\n"
        )
        result = subprocess.run(
            [
                "npm", "run", "test:functional:existing", "--",
                "--retries=1", "--only-changed=HEAD", "--list", Path(fixture).name,
            ],
            cwd=repo / "e2e", env=environment, check=False,
            capture_output=True, text=True,
        )
        print(result.stdout, end="")
        print(result.stderr, end="")
        if result.returncode:
            return result.returncode
        if "Total: 2 tests in 1 file" not in result.stdout:
            print("预期在 desktop 和 mobile 中各列出一项临时用例")
            return 1
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
