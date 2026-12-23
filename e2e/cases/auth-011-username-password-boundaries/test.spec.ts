import { expect, test } from '../../helpers/diagnostic-test';
import { formInput } from '../_shared/form';
import { openHall, openLoginForm, prepareContext, unique } from '../_shared/page';

test('AUTH-011：用户名规范化、最短长度和密码上限', /** 验证AUTH-011：用户名规范化、最短长度和密码上限。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, context }) => {
  await prepareContext(context);
  await openHall(page);
  await openLoginForm(page);
  const username = await formInput(page, 'username-input');
  const password = await formInput(page, 'password-input');
  const submit = await unique(page, 'sign-in-button');
  await test.step('用户名去除两端空格并转换小写', /** 执行用户名去除两端空格并转换小写。 */ async () => {
    await username.fill(' LAIWANVISUAL01 ');
    await password.fill('validate1234');
    await expect(username).toHaveValue('laiwanvisual01');
    await expect(submit).not.toHaveAttribute('aria-disabled', 'true');
  });
  await test.step('五位用户名无效，六位用户名有效', /** 执行五位用户名无效，六位用户名有效。 */ async () => {
    await username.fill('short');
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await username.fill('sixchr');
    await expect(submit).not.toHaveAttribute('aria-disabled', 'true');
  });
  await test.step('尝试输入第二十位后保留合法十九位密码和可提交状态', /** 执行密码长度边界的逐键输入与退格恢复。 */ async () => {
    await username.fill('laiwanvisual01');
    await password.fill('1234567890123456789');
    await expect(submit).not.toHaveAttribute('aria-disabled', 'true');
    await password.press('End');
    await password.press('0');
    await expect(password).toHaveValue('1234567890123456789');
    await expect(submit).not.toHaveAttribute('aria-disabled', 'true');
    await password.press('Backspace');
    await expect(password).toHaveValue('123456789012345678');
    await expect(submit).not.toHaveAttribute('aria-disabled', 'true');
  });
});
