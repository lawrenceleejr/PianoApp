// Renders site/icons/icon.svg to the PNG sizes the page links to.
import { open, ROOT } from './lib.mjs';

const { browser, url, close } = await open();
for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.goto(`${url}site/icons/icon.svg`);
  await page.screenshot({ path: `${ROOT}site/icons/${name}.png` });
}
await close();
