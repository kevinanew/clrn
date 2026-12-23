import { expect, test } from '../_shared/read-account-fixture';
import { formInput } from '../_shared/form';
import { unique } from '../_shared/page';
import { clickAfterSignInNotices } from '../_shared/sign-in-notices';

test('PRIVATE-004：九位数字房号才启用加入，字母输入及粘贴被拒绝', /** 验证PRIVATE-004：九位数字房号才启用加入，字母输入及粘贴被拒绝。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, signedInAccount }) => {
  expect(signedInAccount.userId).toBeTruthy();
  await clickAfterSignInNotices(page, 'private-room-tab');
  const number = await formInput(page, 'personal-room-smooth-pin-code-input');
  const join = await unique(page, 'join-game-button');
  await test.step('空房号和八位房号禁用加入，九位启用', /** 执行空房号和八位房号禁用加入，九位启用。 */ async () => {
    await expect(join).toHaveAttribute('aria-disabled', 'true');
    await number.fill('12345678');
    await expect(join).toHaveAttribute('aria-disabled', 'true');
    await number.fill('123456789');
    await expect(join).not.toHaveAttribute('aria-disabled', 'true');
  });
  await test.step('真实按键清空，输入字母后仍为空且禁用加入', /** 执行真实按键清空，输入字母后仍为空且禁用加入。 */ async () => {
    await number.press('ControlOrMeta+A');
    await number.press('Backspace');
    await expect(number).toHaveValue('');
    await number.pressSequentially('abc');
    await expect(number).toHaveValue('');
    await expect(join).toHaveAttribute('aria-disabled', 'true');
  });
  await test.step('真实剪贴板粘贴九个字母保持禁用，九位数字启用', /** 执行非数字与数字粘贴对照。 */ async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await page.evaluate(/** 写入本轮用于验证非法输入的剪贴板文本。 */ () => navigator.clipboard.writeText('abcdefghi'));
    await number.press('ControlOrMeta+V');
    await expect(number).toHaveValue('');
    await expect(join).toHaveAttribute('aria-disabled', 'true');
    await page.evaluate(/** 写入九位纯数字以确认合法粘贴路径。 */ () => navigator.clipboard.writeText('123456789'));
    await number.press('ControlOrMeta+V');
    await expect(number).toHaveValue('123456789');
    await expect(join).not.toHaveAttribute('aria-disabled', 'true');
  });
});
