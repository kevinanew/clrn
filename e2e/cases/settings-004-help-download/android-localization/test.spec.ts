import { expect, test } from '../../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../../helpers/assertions';
import { environment } from '../../../helpers/environment';
import { openHall, unique } from '../../_shared/page';

const localizedSteps = [
  { language: "pt", steps: [
    "1. No seu dispositivo Android, abra a Play Store",
    "2. Pesquise por GoPlay360 na barra de pesquisa na parte superior da tela",
    "3. Toque em Instalar e aguarde até o fim da instalação",
    "4. Toque em Abrir para iniciar o GoPlay360",
  ] },
  { language: "en", steps: [
    "1. On Your Android Device, tap the PlayStore icon open the App",
    "2. Search for GoPlay360 in the search bar at the top of the screen",
    "3. Click the install and once it finish it show this",
    "4. Tap on the open button to lunch the GoPlay360",
  ] },
  { language: "es", steps: [
    "1. En tu dispositivo Android, abre la Play Store",
    "2. Busca GoPlay360 en la barra de búsqueda de la parte superior",
    "3. Pulsa Instalar y espera a que termine la instalación",
    "4. Pulsa Abrir para iniciar GoPlay360",
  ] },
  { language: "hi", steps: [
    "1. अपने Android डिवाइस पर Play Store खोलें",
    "2. स्क्रीन के ऊपर सर्च बार में GoPlay360 खोजें",
    "3. इंस्टॉल पर टैप करें और इंस्टॉलेशन पूरा होने तक प्रतीक्षा करें",
    "4. GoPlay360 शुरू करने के लिए खोलें पर टैप करें",
  ] },
  { language: "ja", steps: [
    "1. Android 端末で Google Play ストアを開く",
    "2. 画面上部の検索バーで GoPlay360 を検索する",
    "3. インストールをタップし、完了するまで待つ",
    "4. 開くをタップして GoPlay360 を起動する",
  ] },
  { language: "zh-Hans", steps: [
    "1. 在安卓手机上找到Play商店, 点击打开",
    "2. 在搜索栏中搜索来玩",
    "3. 点击安装按钮",
    "4. 点击打开按钮",
  ] },
  { language: "zh-Hant", steps: [
    "1. 在安卓手機上找到Play商店，點擊開啟",
    "2. 在搜尋欄中搜尋來玩",
    "3. 點擊安裝按鈕",
    "4. 點擊開啟按鈕",
  ] },
];

for (const { language, steps } of localizedSteps) {
  test(`SETTINGS-004：Android下载帮助正文与语言一致 ${language}`, /** 从独立游客移动页面打开教程，核验四条 Android 安装教程。
   * @param fixtures - 测试浏览器页面、上下文和设备参数。 */ async ({ page, context, isMobile }) => {
    test.skip(!isMobile, '使用缺陷复现的手机视口');
    await page.setViewportSize({ width: 320, height: 568 });
    await context.addInitScript(/** 为新游客会话初始化选定语言。
     * @param code - 当前测试语言代码。 */ code => localStorage.setItem('app.language.code.key', code), language);
    await openHall(page);
    if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
    await (await unique(page, 'settings-tab')).click();
    await (await unique(page, 'download-help')).click();
    await (await unique(page, 'android-button')).click();
    await expect(await unique(page, 'download-android-help-view')).toHaveText(steps.join(' '), { useInnerText: true });
  });
}
