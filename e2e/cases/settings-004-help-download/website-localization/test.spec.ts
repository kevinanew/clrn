import { expect, test } from '../../../helpers/diagnostic-test';
import { expectBuildVersion } from '../../../helpers/assertions';
import { environment } from '../../../helpers/environment';
import { openHall, unique } from '../../_shared/page';

const localizedSteps = [
  { language: "pt", steps: [
    "1. Digite o endereço do site oficial na barra de endereços do navegador https://www.shafayouxi.org",
    "2. Encontre o botão de download local e toque para baixar",
  ] },
  { language: "en", steps: [
    "1. Enter the official website address in the browser address bar https://www.shafayouxi.org",
    "2. Find the local download button and click to download",
  ] },
  { language: "es", steps: [
    "1. Introduce la dirección del sitio web oficial en la barra de direcciones del navegador https://www.shafayouxi.org",
    "2. Busca el botón de descarga local y pulsa para descargar",
  ] },
  { language: "hi", steps: [
    "1. ब्राउज़र के पता बार में आधिकारिक वेबसाइट का पता दर्ज करें https://www.shafayouxi.org",
    "2. स्थानीय डाउनलोड बटन ढूँढें और डाउनलोड करने के लिए उस पर टैप करें",
  ] },
  { language: "ja", steps: [
    "1. ブラウザのアドレスバーに公式サイトのURLを入力します https://www.shafayouxi.org",
    "2. ローカルダウンロードボタンを探して、タップしてダウンロードします",
  ] },
  { language: "zh-Hans", steps: [
    "1. 在浏览器地址栏输入官网网址 https://www.shafayouxi.org",
    "2. 找到本地下载按钮，点击下载",
  ] },
  { language: "zh-Hant", steps: [
    "1. 在瀏覽器網址列輸入官網網址 https://www.shafayouxi.org",
    "2. 找到本機下載按鈕，點擊下載",
  ] },
];

for (const { language, steps } of localizedSteps) {
  test(`SETTINGS-004：官网下载帮助正文与语言一致 ${language}`, /** 从独立游客移动页面打开教程，核验两条官网下载安装步骤和真实网址。
   * @param fixtures - 测试浏览器页面、上下文和设备参数。 */ async ({ page, context, isMobile }) => {
    test.skip(!isMobile, '使用缺陷复现的手机视口');
    await page.setViewportSize({ width: 320, height: 568 });
    await context.addInitScript(/** 为新游客会话初始化选定语言。
     * @param code - 当前测试语言代码。 */ code => localStorage.setItem('app.language.code.key', code), language);
    await openHall(page);
    if (environment.expectedBuildSha) await expectBuildVersion(page, environment.stagingUrl);
    await (await unique(page, 'settings-tab')).click();
    await (await unique(page, 'download-help')).click();
    await (await unique(page, 'official_website-button')).click();
    await expect(await unique(page, 'download-official-website-help-view')).toHaveText(steps.join(' '), { useInnerText: true });
  });
}
