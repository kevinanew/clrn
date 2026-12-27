import { expect, test } from '../_shared/read-account-fixture';
import { unique } from '../_shared/page';
import { goBack } from '../_shared/navigation';

test('SETTINGS-002：浏览账号安全四个分支并安全返回', /** 验证SETTINGS-002：浏览账号安全四个分支并安全返回。
 * @param root0 - 当前调用提供的页面、账号或其他夹具。 */ async ({ page, signedInAccount }) => {
  await test.step('登录并进入账号与安全', /** 执行登录并进入账号与安全。 */ async () => {
    expect(signedInAccount.userId).toBeTruthy();
    await (await unique(page, 'settings-tab')).click();
    await (await unique(page, 'account-security')).click();
    await expect(await unique(page, 'account-security-items-list')).toContainText('绑定手机号');
  });
  await test.step('浏览绑定手机，确认区号和空表单后返回', /** 执行浏览绑定手机，确认区号和空表单后返回。 */ async () => {
    await (await unique(page, 'account-security-item-0')).click();
    await expect(await unique(page, 'country-code-text')).toHaveText(/^\+\d+$/);
    await expect(await unique(page, 'phone-number-input')).toHaveValue('');
    await goBack(page);
    await expect(await unique(page, 'account-security-item-0')).toHaveText('绑定手机号');
  });
  await test.step('浏览绑定邮箱说明后返回', /** 执行浏览绑定邮箱说明后返回。 */ async () => {
    await (await unique(page, 'account-security-item-1')).click();
    await expect(await unique(page, 'email-address-input')).toHaveValue('');
    await expect(await unique(page, 'bind-email-tips')).toContainText('账号登录、安全验证、修改密码');
    await goBack(page);
  });
  await test.step('浏览改密空表单后返回', /** 执行浏览改密空表单后返回。 */ async () => {
    await (await unique(page, 'account-security-item-2')).click();
    for (const id of ['old-password-input', 'new-password-input']) {
      await expect(await unique(page, id)).toHaveValue('');
      await expect(await unique(page, id)).toHaveAttribute('type', 'password');
    }
    await goBack(page);
  });
  await test.step('阅读注销影响并选择暂不注销', /** 执行阅读注销影响并选择暂不注销。 */ async () => {
    await (await unique(page, 'account-security-item-3')).click();
    await expect(await unique(page, 'explanation-text')).toHaveText('以下信息将被清空且无法找回');
    await expect(await unique(page, 'all-clubs-and-rooms-text')).toHaveText('所有俱乐部和房间');
    await (await unique(page, 'cancel-button')).click();
    await expect(await unique(page, 'account-security-items-list')).toContainText('修改密码');
  });
});

test('SETTINGS-002：320×568 窄屏滚动后可见注销说明页两个按钮', /**
 * 验证真实滚动能在短视口显示下一步和取消。
 * @param fixtures - 已登录的独立浏览器会话。
 */ async ({ page, signedInAccount }) => {
  expect(signedInAccount.userId).toBeTruthy();
  await page.setViewportSize({ width: 320, height: 568 });
  await (await unique(page, 'settings-tab')).click();
  await (await unique(page, 'account-security')).click();
  await (await unique(page, 'account-security-item-3')).click();
  const next = await unique(page, 'next-step-button');
  const cancel = await unique(page, 'cancel-button');

  // 点击会自动滚动目标部分进入视口，所以只通过真实滚轮操作验证可达性。
  await page.mouse.move(160, 300);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.mouse.wheel(0, 650);
  }
  await expect(next, '下一步按钮应完整进入视口').toBeInViewport({ ratio: 1 });
  await expect(cancel, '取消按钮应完整进入视口').toBeInViewport({ ratio: 1 });
});
