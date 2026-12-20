import { readFileSync } from 'node:fs';

const message = readFileSync(process.argv[2], 'utf8');
const skipTag = /\[(?:skip ci|ci skip|no ci|skip actions|actions skip)\]/i;
const skipTrailer = /^\s*skip-checks:\s*true\s*$/im;
if (skipTag.test(message) || skipTrailer.test(message)) {
  console.error('提交信息不得包含跳过 CI 的标记或 skip-checks trailer，请移除后重试。');
  process.exitCode = 1;
}
