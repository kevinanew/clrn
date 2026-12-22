/** 运行独立价格提示浏览器回归，证据和临时基准不写入正式快照目录。 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const directory = __dirname;
const moduleRequire = createRequire(path.join(directory, 'priceAlert.browser.ts'));
const command = path.join(path.dirname(moduleRequire.resolve('@playwright/test/package.json')), 'cli.js');

/** 创建本轮专用配置，普通基准永远不参与更新。
 * @param evidence - 本轮输出目录。
 */
async function configuration(evidence: string) {
  const file = path.join(evidence, 'playwright.config.mjs');
  await writeFile(file, `export default ${JSON.stringify({
    testDir: directory, testMatch: 'priceAlertRegression.ts', outputDir: path.join(evidence, 'results'),
    snapshotPathTemplate: `${evidence}/snapshots/{arg}{ext}`, updateSnapshots: 'all',
    timeout: 90_000, workers: 1, retries: 0, reporter: [['line'], ['json', { outputFile: path.join(evidence, 'report.json') }]],
    projects: [{ name: 'desktop', use: { viewport: { width: 450, height: 250 }, video: 'on' } }],
  })};`);
  return file;
}

test('价格错误立即阻止真实德州素材采样', /** 使用真实浏览器子进程执行隔离回环证据与原测试入口。 */ async () => {
  const retained = process.env.CLRN_PRICE_ALERT_EVIDENCE;
  const evidence = retained ?? await mkdtemp(path.join(tmpdir(), 'clrn-price-alert-'));
  await mkdir(evidence, { recursive: true });
  try {
    const config = await configuration(evidence);
    const result = spawnSync(process.execPath, [command, 'test', '--config', config], {
      cwd: directory, encoding: 'utf8', timeout: 180_000,
    });
    await writeFile(path.join(evidence, 'run.log'), `${result.stdout ?? ''}\n${result.stderr ?? ''}`);
    assert.ifError(result.error);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  } finally {
    if (!retained) await rm(evidence, { recursive: true, force: true });
  }
});
