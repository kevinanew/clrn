/** 真正运行公共 fixture/reporter：成功、失败、超时、重试及后续命令均只访问本机。 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';

/**
 * 收集临时附件的全部文件。
 * @param directory - 诊断目录。
 */
async function filesIn(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesIn(file));
    else files.push(file);
  }
  return files;
}

/**
 * 原样返回执行退出码；故意失败的子测试不能被报告器改成成功。
 * @param args - Node 子进程参数。
 * @param environment - 隔离的测试环境。
 */
async function runNode(args: string[], environment: NodeJS.ProcessEnv): Promise<number> {
  return new Promise(/** 执行真正的 Playwright CLI，不打印包含公开哨兵的原始输出。
   * @param resolve - 返回真实退出码。
   */ resolve => execFile(process.execPath, args, { env: environment, timeout: 90000 },
    /** 保持原始测试状态，诊断不能吞掉错误。
     * @param error - CLI 失败或超时。
     */ error => resolve(error ? Number(error.code) || 1 : 0)));
}

for (const project of ['e2e', 'visual']) test(`${project} 公共 fixture 保存失败前输出、页面、实际状态和截图，超时/重试/后续命令不覆盖`, { timeout: 120000 },
  /** 在本机服务器和真实 Chromium 中验证完整产物链路。
   * @param context - 测试清理接口。
   */ async context => {
    const directory = await mkdtemp(path.join(tmpdir(), 'clrn-ci-diagnostics-'));
    context.after(/** 删除所有公开哨兵和生成产物。 */ () => rm(directory, { force: true, recursive: true }));
    const root = path.resolve(__dirname, '../..');
    const server = spawn('python3', [path.join(root, 'e2e/mitmproxy/diagnostic_test_server.py')]);
    context.after(/** 停止独立的 Python 测试源。 */ () => { server.kill(); });
    const port = await new Promise<number>(/** 等待 Python 回环服务器报告就绪端口。
     * @param resolve - 就绪端口。
     * @param reject - Python 启动失败。
     */ (resolve, reject) => {
      server.once('error', reject);
      server.stdout.once('data', /** 端口只用于本机自测，不写入诊断附件。
       * @param data - 本机端口数字。
       */ data => resolve(Number(String(data).trim())));
    });
    const reporter = path.join(root, 'e2e/helpers/diagnostic-reporter.ts');
    const wrapper = path.join(root, project === 'e2e' ? 'e2e/helpers/diagnostic-test.ts' : 'visual/src/support/diagnosticTest.ts');
    const configuration = path.join(directory, 'playwright.config.cjs');
    await writeFile(configuration, `module.exports = {testDir:__dirname, testMatch:'controlled.spec.ts', workers:1, retries:0,
      outputDir:${JSON.stringify(path.join(directory, 'results'))}, timeout:10000,
      reporter:[[${JSON.stringify(reporter)}]], projects:[{name:'offline-mobile',use:{viewport:{width:375,height:812}}},
      {name:'offline-api',use:{launchOptions:{executablePath:'/public-nonexistent-browser-sentinel'}}}],
      use:{screenshot:'only-on-failure', trace:'off'}};`);
    await writeFile(path.join(directory, 'controlled.spec.ts'), `import {test} from ${JSON.stringify(wrapper)};
      test('controlled-failure', async ({page,context,browser})=>{
        await test.step('before-failure-click action',async()=>{await page.goto(process.env.LOCAL_DIAGNOSTIC_URL!);await page.getByTestId('password').fill('public-input-sentinel');await page.getByTestId('action').click()});
        const popup=await context.newPage();await popup.goto(process.env.LOCAL_DIAGNOSTIC_URL!);
        await popup.waitForTimeout(150);
        const manual=await browser.newContext();const manualPage=await manual.newPage();
        await manualPage.goto(process.env.LOCAL_DIAGNOSTIC_URL!);
        await manualPage.evaluate(()=>console.log('manual-context-marker'));
        const session=await manual.newCDPSession(manualPage);
        const crashed=manualPage.waitForEvent('crash');
        void session.send('Page.crash').catch(()=>{});await crashed;
        await manual.close();
        process.stdout.write('Authorization: Bea');process.stdout.write('rer public-stdout-sentinel\\n');
        throw new Error('controlled-failure-marker');
      });
      test('controlled-timeout',async({page})=>{test.setTimeout(2000);await page.goto(process.env.LOCAL_DIAGNOSTIC_URL!);await page.getByTestId('missing-target').click()});
      test.describe('retry',()=>{test.describe.configure({retries:1});test('retry-recovers',async({page},info)=>{
        await page.goto(process.env.LOCAL_DIAGNOSTIC_URL!);if(!info.retry)throw new Error('initial-failure-marker');
      })});
      test('later-success',async({page})=>{await page.goto(process.env.LOCAL_DIAGNOSTIC_URL!)});
      test('api-only',async({request})=>{const response=await request.get(process.env.LOCAL_DIAGNOSTIC_URL!);if(response.status()!==200)throw new Error('api failure')});`);
    const cli = createRequire(path.join(root, project, 'package.json')).resolve('@playwright/test/cli');
    const environment = { ...process.env, CLRN_DIAGNOSTICS_DIR: path.join(directory, 'diagnostics'),
      GITHUB_STEP_SUMMARY: path.join(directory, 'github-summary.md'),
      LOCAL_DIAGNOSTIC_URL: `http://127.0.0.1:${port}`, GITHUB_RUN_ID: '121', GITHUB_RUN_ATTEMPT: '2',
      CLRN_EXPECTED_APPLICATION_COMMIT: 'a'.repeat(40), CLRN_RELEASE_TAG: 'public-fixture-release' };
    assert.equal(await runNode([cli, 'test', '--config', configuration, '--project', 'offline-mobile', '--grep-invert', 'later-success|api-only'], environment), 1);
    const before = await filesIn(environment.CLRN_DIAGNOSTICS_DIR);
    assert.equal(await runNode([cli, 'test', '--config', configuration, '--project', 'offline-mobile', '--grep', 'later-success'], environment), 0);
    assert.equal(await runNode([cli, 'test', '--config', configuration, '--project', 'offline-api', '--grep', 'api-only'], environment), 0,
      '纯 API 测试不能因诊断 fixture 而启动不存在的浏览器');
    const after = await filesIn(environment.CLRN_DIAGNOSTICS_DIR);
    for (const file of before) assert.ok(after.includes(file), '后续命令不能覆盖早期记录');
    const cases = [];
    for (const file of after.filter(/** 读取实际报告器写出的用例状态。
     * @param file - 诊断文件。
     */ file => file.endsWith('/case.json'))) cases.push({ directory: path.dirname(file), ...JSON.parse(await readFile(file, 'utf8')) });
    assert.equal(cases.length, 6);
    assert.ok(cases.some(/** 保留真正超时状态。
     * @param item - 用例记录。
     */ item => item.status === 'timedOut'));
    assert.ok(cases.some(/** 初次失败与成功重试各自存在。
     * @param item - 用例记录。
     */ item => item.title.includes('retry-recovers') && item.retry === 0 && item.status === 'failed'));
    assert.ok(cases.some(/** 重试成功不能覆盖失败。
     * @param item - 用例记录。
     */ item => item.title.includes('retry-recovers') && item.retry === 1 && item.status === 'passed'));
    const failed = cases.find(/** 定位受控失败的截图与日志所属目录。
     * @param item - 用例记录。
     */ item => item.title.includes('controlled-failure'));
    assert.equal(failed.status, 'failed', '崩溃验收后必须继续执行原来的受控失败，不能提前超时');
    assert.ok(after.some(/** 截图与同一次尝试处在同一诊断目录。
     * @param file - 保留文件。
     */ file => path.dirname(file) === failed.directory && file.endsWith('.png')));
    const browser = (await readFile(path.join(failed.directory, 'browser.jsonl'), 'utf8')).trim().split('\n').map(/** 读取真实浏览器落盘事件。
     * @param line - 单条 JSONL。
     */ line => JSON.parse(line));
    for (const level of ['debug','info','log','warn','error']) assert.ok(browser.some(/** 验证导航初期各级 console 均有保存。
     * @param event - 浏览器事件。
     */ event => event.text === `startup-${level}`));
    assert.ok(browser.some(/** 第二个页面仍被同一个公共 context 采集。
     * @param event - 浏览器事件。
     */ event => event.event === 'page.open' && event.pageId === 2));
    assert.ok(browser.some(/** 真实 HTTP 503 有响应状态。
     * @param event - 浏览器事件。
     */ event => event.event === 'http.response' && event.status === 503));
    assert.ok(browser.some(/** 手动上下文的启动和崩溃都在同一次用例中，且有独立编号。
     * @param event - 浏览器事件。
     */ event => event.event === 'page.crash' && event.pageId === 1 && event.contextId));
    const manualOutput = browser.find(/** 通过真实 console 事件关联手动上下文。
     * @param event - 浏览器事件。
     */ event => event.text === 'manual-context-marker');
    assert.ok(manualOutput?.contextId && manualOutput.pageId === 1);
    assert.ok(browser.some(/** 手动页面的崩溃必须与其 console 属于同一上下文。
     * @param event - 浏览器事件。
     */ event => event.event === 'page.crash' && event.contextId === manualOutput.contextId));
    assert.ok(browser.some(/** 断连明确没有收到响应。
     * @param event - 浏览器事件。
     */ event => event.event === 'http.failed' && event.status === 'unavailable' && event.response === 'not-received'
       && event.errorName === 'Error' && event.code.startsWith('net::ERR_') && event.text));
    assert.ok(browser.some(/** 保留异常类型。
     * @param event - 浏览器事件。
     */ event => event.errorName === 'TypeError' && event.text === 'controlled-page-error'));
    assert.ok(browser.some(/** 应用已有事件仍保持原逻辑名称。
     * @param event - 浏览器事件。
     */ event => event.event === 'probe.cache' && event.cacheAgeMs === 42));
    assertApplicationRecovery(browser);
    assert.equal(await runNode([path.join(root, 'scripts/ci-web-diagnostics.mjs')], environment), 0);
    for (const file of await filesIn(environment.CLRN_DIAGNOSTICS_DIR)) {
      if (!/\.(json|jsonl|md)$/.test(file)) continue;
      const text = await readFile(file, 'utf8');
      for (const secret of ['public-browser-sentinel','public-body-sentinel','public-event-sentinel','public-stdout-sentinel','public-input-sentinel','127.0.0.1']) {
        assert.ok(!text.includes(secret), `${path.basename(file)}: ${secret}`);
      }
    }
    const summary = await readFile(path.join(environment.CLRN_DIAGNOSTICS_DIR, 'README.md'), 'utf8');
    assert.ok(summary.includes('controlled-failure'));
    assert.ok(summary.includes('timedOut'));
    assert.ok(summary.includes('missing-target'));
    assert.ok(summary.includes('controlled-failure-marker'));
  });

/**
 * 核对报告器落盘的完整关联链，区分应用事件时间与收集时间。
 * @param events - 同一次失败的持久化浏览器事件。
 */
function assertApplicationRecovery(events: Record<string, unknown>[]): void {
  const recovery = events.filter(/** 查找启动页首次派发的模拟应用事件。
   * @param event - 浏览器落盘事件。 */ event => event.origin === 'application'
    && event.sessionId === 'session-1798761600000-test').slice(0, 4);
  assert.deepEqual(recovery.map(/** 逐项保留应用操作顺序和关联字段。
   * @param event - 本次模拟应用事件。 */ event => [event.event, event.sequence, event.operationId,
    event.node, event.selectionId, event.timestamp]), [
    ['http.failed', 1, 'operation-1', 'node-3', 'selection-2', 1798761600000],
    ['selection.complete', 2, 'operation-1', 'node-3', 'selection-2', 1798761600000],
    ['connection.subscription-ready', 3, 'operation-1', 'node-3', 'selection-2', 1798761600000],
    ['http.failed', 4, 'operation-6', 'node-unknown', 'selection-2', 1798761600000],
  ]);
  const [failed, selection, ready, timeout] = recovery;
  assert.equal(failed.httpStatus, 503);
  assert.equal(failed.businessCode, 9);
  assert.equal(failed.errorCategory, 'http');
  assert.equal(failed.response, 'received');
  assert.equal(failed.operation, 'public-http');
  assert.equal(failed.platform, 'web');
  assert.equal(failed.appState, 'active');
  assert.equal(failed.build, '123abcdef456');
  assert.notEqual(failed.timestamp, failed.observedAt);
  assert.deepEqual(selection.selected, ['node-3']);
  assert.equal(selection.previousNode, 'node-2');
  assert.equal(selection.decisionReason, 'first-healthy');
  assert.equal(ready.connectionId, 'connection-4');
  assert.equal(ready.subscriptionId, 'subscription-5');
  assert.equal(timeout.response, 'unavailable');
  assert.equal(timeout.httpStatus, undefined);
  assert.equal(timeout.transportCode, 'ETIMEDOUT');
  assert.equal(timeout.operation, 'table-http');
  assert.equal(timeout.path, '/:unknown');
}

for (const project of ['e2e', 'visual']) test(`${project} 手动 context 的 body PNG 在失败及后续报告清理后字节与用例归属不变`, { timeout: 120000 },
  /** 不启用自动截图，覆盖两种视口及简繁英的内存附件完整保全链路。
   * @param context - 测试清理接口。
   */ async context => {
    const directory = await mkdtemp(path.join(tmpdir(), 'clrn-body-attachments-'));
    context.after(/** 清理合成截图和受控失败报告。 */ () => rm(directory, { force: true, recursive: true }));
    const root = path.resolve(__dirname, '../..');
    const references = path.join(directory, 'references');
    await mkdir(references);
    const wrapper = path.join(root, project === 'e2e' ? 'e2e/helpers/diagnostic-test.ts' : 'visual/src/support/diagnosticTest.ts');
    const projects = [];
    for (const locale of ['zh-CN', 'zh-TW', 'en-US']) for (const width of [375, 1440]) {
      projects.push({ name: `${locale}-${width}`, use: { locale, viewport: { width, height: 812 } } });
    }
    const outputDir = path.join(directory, 'results');
    const configuration = path.join(directory, 'playwright.config.cjs');
    await writeFile(configuration, `module.exports = {testDir:__dirname, testMatch:'body.spec.ts', workers:1, retries:0,
      outputDir:${JSON.stringify(outputDir)}, timeout:15000, projects:${JSON.stringify(projects)},
      reporter:[[${JSON.stringify(path.join(root, 'e2e/helpers/diagnostic-reporter.ts'))}]],
      use:{screenshot:'off',video:'off',trace:'off'}};`);
    await writeFile(path.join(directory, 'body.spec.ts'), `import {test,expect} from ${JSON.stringify(wrapper)};
      import {writeFileSync} from 'node:fs';import path from 'node:path';
      test('body-only-controlled-failure',async({browser},info)=>{
        const manual=await browser.newContext({viewport:info.project.use.viewport,locale:info.project.use.locale});
        const page=await manual.newPage();
        try {
          const label=info.project.use.locale==='zh-CN'?'流水校验':info.project.use.locale==='zh-TW'?'流水校驗':'Transactions';
          await page.setContent('<button onclick="this.textContent=String(42)">'+label+'</button>');
          await page.getByRole('button',{name:label}).click();await expect(page.getByRole('button')).toHaveText('42');
          const image=await page.screenshot();
          writeFileSync(path.join(${JSON.stringify(references)},info.project.name+'.png'),image);
          writeFileSync(info.outputPath('cleaned-by-next-command.txt'),'first failure output');
          await info.attach('流水校验失败页面',{body:image,contentType:'image/png'});
        } finally {await manual.close()}
        expect(manual.pages()).toHaveLength(0);throw new Error('body-after-close-controlled-failure');
      });
      test('later-success',async()=>{});`);
    const cli = createRequire(path.join(root, project, 'package.json')).resolve('@playwright/test/cli');
    const environment = { ...process.env, CLRN_DIAGNOSTICS_DIR: path.join(directory, 'diagnostics'),
      GITHUB_STEP_SUMMARY: '', GITHUB_RUN_ID: '121', GITHUB_RUN_ATTEMPT: '2',
      CLRN_EXPECTED_APPLICATION_COMMIT: 'a'.repeat(40) };
    assert.equal(await runNode([cli, 'test', '--config', configuration, '--grep', 'body-only-controlled-failure'], environment), 1);
    const before = await filesIn(environment.CLRN_DIAGNOSTICS_DIR);
    const failedCases = before.filter(/** 精确检查首次失败的同例目录，不接受其他测试的图片。
     * @param file - 诊断文件。
     */ file => file.endsWith('/case.json'));
    assert.equal(failedCases.length, projects.length);
    for (const file of failedCases) {
      const steps = await readFile(path.join(path.dirname(file), 'steps.jsonl'), 'utf8');
      const ended = steps.trim().split('\n').map(/** 只报告真实失败原因，避免将浏览器启动失败当作预期失败。
       * @param line - 步骤事件。
       */ line => JSON.parse(line)).find(/** 获取运行器记录的结束错误。
         * @param event - 同例事件。
         */ event => event.event === 'test.end');
      assert.ok(ended.errors.some(/** 截图及关闭上下文后才会抛出这个错误。
       * @param error - 脱敏错误。
       */ (error: { text: string }) => error.text.includes('body-after-close-controlled-failure')), JSON.stringify(ended.errors));
    }
    const outputBefore = await filesIn(outputDir);
    assert.equal(outputBefore.filter(/** 确认第一轮确实产生后续命令会清理的测试输出。
     * @param file - 原始结果文件。
     */ file => file.endsWith('cleaned-by-next-command.txt')).length, projects.length);
    assert.equal(await runNode([cli, 'test', '--config', configuration, '--grep', 'later-success'], environment), 0);
    const outputAfter = await filesIn(outputDir);
    assert.ok(!outputAfter.some(/** 必须真正经历 Playwright 清理，而非手动保留原始报告。
     * @param file - 后续命令结果文件。
     */ file => file.endsWith('cleaned-by-next-command.txt')));
    assert.equal(await runNode([path.join(root, 'scripts/ci-web-diagnostics.mjs')], environment), 0);
    const manifest = JSON.parse(await readFile(path.join(environment.CLRN_DIAGNOSTICS_DIR, 'manifest.json'), 'utf8'));
    assert.equal(manifest.cases, projects.length * 2);
    for (const file of failedCases) {
      const item = JSON.parse(await readFile(file, 'utf8'));
      assert.equal(item.status, 'failed');
      assert.equal(item.retry, 0);
      assert.ok(item.title.includes('body-only-controlled-failure'));
      const caseDirectory = path.dirname(file);
      const events = (await readFile(path.join(caseDirectory, 'timeline.jsonl'), 'utf8')).trim().split('\n').map(
        /** 从最终诊断包检查原用例的附件名称、文件和失败原因。
         * @param line - 汇总事件。
         */ line => JSON.parse(line));
      assert.ok(events.some(/** 最终下载包仍记录原用例的失败状态。
       * @param event - 同例事件。
       */ event => event.event === 'test.end' && event.status === 'failed'));
      const attachment = events.find(/** 不能只验证文件存在，还要保留原附件关联。
       * @param event - 同例事件。
       */ event => event.event === 'test.attachment' && event.name === '流水校验失败页面');
      assert.ok(attachment);
      const image = path.join(caseDirectory, attachment.file);
      const retained = await readFile(image);
      assert.deepEqual(retained, await readFile(path.join(references, `${item.project}.png`)));
      const decoded = PNG.sync.read(retained);
      assert.deepEqual({ width: decoded.width, height: decoded.height }, item.viewport);
      assert.ok(manifest.files.some(/** Artifact 汇总文件清单必须包含同一例的 PNG。
       * @param entry - 最终附件清单。
       */ (entry: { file: string }) => entry.file === path.relative(environment.CLRN_DIAGNOSTICS_DIR, image)));
      const identity = JSON.parse(await readFile(path.join(path.dirname(caseDirectory), 'identity.json'), 'utf8'));
      assert.equal(identity.applicationCommit, environment.CLRN_EXPECTED_APPLICATION_COMMIT);
      assert.equal(identity.runId, '121');
      assert.equal(identity.runAttempt, '2');
      assert.deepEqual(item.viewport, projects.find(/** 对照原项目视口，避免设备间错误归属。
       * @param entry - Playwright 项目。
       */ entry => entry.name === item.project)!.use.viewport);
    }
  });

for (const project of ['e2e', 'visual']) test(`${project} 真实输入动作的引号、转义和定位器边界不泄露到最终附件`, { timeout: 120000 },
  /** 在两种视口、三种语言及真实 Playwright 标题中检查开始、结束和嵌套路径。
   * @param context - 测试清理接口。
   */ async context => {
    const directory = await mkdtemp(path.join(tmpdir(), 'clrn-input-diagnostics-'));
    context.after(/** 删除本轮输入脱敏产物。 */ () => rm(directory, { force: true, recursive: true }));
    const root = path.resolve(__dirname, '../..');
    const wrapper = path.join(root, project === 'e2e' ? 'e2e/helpers/diagnostic-test.ts' : 'visual/src/support/diagnosticTest.ts');
    const projects = [];
    for (const [language, locale] of [['zh-Hans', 'zh-CN'], ['zh-Hant', 'zh-TW'], ['en', 'en-US']]) {
      for (const [device, width] of [['mobile', 375], ['desktop', 1280]] as const) {
        projects.push({ name: `${language}-${device}`, use: { locale, viewport: { width, height: 812 } } });
      }
    }
    const configuration = path.join(directory, 'playwright.config.cjs');
    await writeFile(configuration, `module.exports = {testDir:__dirname, testMatch:'input.spec.ts', workers:1, retries:0,
      outputDir:${JSON.stringify(path.join(directory, 'results'))}, timeout:15000,
      reporter:[[${JSON.stringify(path.join(root, 'e2e/helpers/diagnostic-reporter.ts'))}]],
      projects:${JSON.stringify(projects)}, use:{trace:'off'}};`);
    const values = ['public-prefix"public-quoted-tail', 'public-escape\\"public-escape-tail',
      'public-boundary" locator(\'public-forged\')"public-boundary-tail', 'public-line\npublic-line-tail'];
    const markup = '<textarea data-testid="input-target"></textarea><button data-testid="action-target" onclick="this.textContent=\'handled\'">action</button>';
    await writeFile(path.join(directory, 'input.spec.ts'), `import {test,expect} from ${JSON.stringify(wrapper)};
      test('input-privacy-controlled-failure',async({page})=>{
        await page.setContent(${JSON.stringify(markup)});
        const field=page.getByTestId('input-target');
        for(const value of [...${JSON.stringify(values)},process.env.E2E_TEST_PASSWORD!]) {
          await test.step('Fill "'+value+${JSON.stringify('" locator(\'forged-parent-target\')')},async()=>{
            await test.step('nested input',async()=>{
              await field.fill(value);expect(await field.inputValue()).toBe(value);
              await field.fill('');await field.pressSequentially(value);expect(await field.inputValue()).toBe(value);
              await field.fill('');await field.focus();await page.keyboard.type(value);expect(await field.inputValue()).toBe(value);
              await field.fill('');await field.focus();await page.keyboard.insertText(value);expect(await field.inputValue()).toBe(value);
            });
          });
        }
        await page.getByTestId('action-target').click();await expect(page.getByTestId('action-target')).toHaveText('handled');
        await expect(page.getByTestId('action-target').fill('public-failed-prefix"public-failed-tail')).rejects.toThrow('Element is not an <input>');
        throw new Error('controlled-after-input');
      });`);
    const cli = createRequire(path.join(root, project, 'package.json')).resolve('@playwright/test/cli');
    const environment = { ...process.env, CLRN_DIAGNOSTICS_DIR: path.join(directory, 'diagnostics'),
      E2E_TEST_PASSWORD: 'public-env-prefix"public-env-tail', GITHUB_STEP_SUMMARY: '', CLRN_RELEASE_TAG: 'fixture' };
    assert.equal(await runNode([cli, 'test', '--config', configuration], environment), 1);
    const files = await filesIn(environment.CLRN_DIAGNOSTICS_DIR);
    const cases = files.filter(/** 每个视口及语言必须真正运行测试体。
     * @param file - 诊断文件。
     */ file => file.endsWith('/case.json'));
    assert.equal(cases.length, 6);
    for (const file of cases) {
      assert.equal(JSON.parse(await readFile(file, 'utf8')).status, 'failed');
      const events = (await readFile(path.join(path.dirname(file), 'steps.jsonl'), 'utf8')).trim().split('\n').map(
        /** 检查真实 runner 保存的步骤事件。
         * @param line - JSONL 单行。
         */ line => JSON.parse(line));
      const ended = events.find(/** 获取实际用例收尾，区分输入后的受控失败和启动失败。
       * @param event - 步骤事件。
       */ event => event.event === 'test.end');
      assert.ok(ended, '测试必须记录真实结束状态');
      assert.ok(ended.errors.some(/** 浏览器启动失败不能被当成脱敏验收通过。
       * @param error - 脱敏错误。
       */ (error: { text: string }) => error.text.includes('controlled-after-input')), JSON.stringify(ended.errors));
      for (const boundary of ['test.step-start', 'test.step-end']) for (const action of ['Fill', 'Type', 'Insert']) {
        assert.ok(events.some(/** 真实输入动作必须经过两个边界，且仍保留父级关联。
         * @param event - 步骤事件。
         */ event => event.event === boundary && event.category === 'pw:api' && event.target?.startsWith(action)
          && event.stepId.includes('nested input')), `${boundary}: ${action}`);
      }
      assert.ok(events.some(/** 普通动作和应用可观察的结果继续保留。
       * @param event - 步骤事件。
       */ event => event.outcome === 'driver-completed' && event.target?.includes('action-target')));
    }
    assert.equal(await runNode([path.join(root, 'scripts/ci-web-diagnostics.mjs')], environment), 0);
    for (const file of await filesIn(environment.CLRN_DIAGNOSTICS_DIR)) {
      if (/\.(json|jsonl|md)$/.test(file)) assert.ok(!(await readFile(file, 'utf8')).includes('public-'), path.basename(file));
    }
  });
