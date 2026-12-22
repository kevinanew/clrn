import { appendFileSync } from 'node:fs';
import { ciAccountCredentials } from './ci-accounts.mjs';
import { prepareTestAccountCoins, readTestingApiToken } from './prepare-test-account.mjs';
import { prepareTestAccountRooms } from './prepare-test-account-rooms.mjs';

// concurrency 在 job 开始前生效；余额准备和凭据注入均在账号独占锁内执行。
if (!process.env.GITHUB_ENV || process.env.GITHUB_ACTIONS !== 'true') throw new Error('CI 凭据注入只能在 GitHub Actions 内执行。');
if (process.env.GITHUB_REPOSITORY !== 'kevinanew/clrn') throw new Error('CLRN 的 CI 账号只允许在 kevinanew/clrn 仓库使用。');
const { username, password } = ciAccountCredentials(process.env.CLRN_CI_TEST_ACCOUNTS, process.env.CLRN_CI_ACCOUNT);
// Mask 命令需要转义工作流控制字符，即使未来密码包含特殊字符也不能注入日志命令。
console.log(`::add-mask::${password.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
const session = await prepareTestAccountCoins({ username, password }, await readTestingApiToken());
await prepareTestAccountRooms(session);
console.log('已核对本任务账号金币余额为 10000');
const values = { E2E_TEST_USERNAME: username, E2E_TEST_PASSWORD: password,
  E2E_CREATION_USERNAME: username, E2E_CREATION_PASSWORD: password,
  VISUAL_USERNAME: username, VISUAL_PASSWORD: password, CLRN_TEST_ACCOUNT_LEASED_USER_ID: session.userId };
appendFileSync(process.env.GITHUB_ENV, Object.entries(values).map(/** 将当前条目映射为`${key}=${value}\n`。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ ([key,value]) => `${key}=${value}\n`).join(''));
console.log(`本任务独占 CI 账号：${username}`);
