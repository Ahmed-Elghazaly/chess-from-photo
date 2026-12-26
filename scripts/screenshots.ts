// Takes the README screenshots from a running preview: npx vite preview --port 4173, then npx tsx scripts/screenshots.ts docs/images-raw
import { chromium, type Page } from '@playwright/test';
const base = 'http://localhost:4173/';
const out = process.argv[2] ?? '/tmp/look';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
const done = (p: Page) =>
  p.waitForFunction(() => /depth 18,/.test(document.querySelector('#engine-meta')?.textContent ?? ''), null, {
    timeout: 120_000,
  });

let p = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
await p.goto(`${base}?sample=1`);
await done(p);
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/hero.png` });

await p.goto(base);
await p.waitForTimeout(800);
await p.screenshot({ path: `${out}/start.png` });

await p.goto(`${base}?sample=2`);
await done(p);
await p.locator('.sq[data-sq="e4"]').click();
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/picker.png` });
await p.locator('#picker-grid').getByRole('button', { name: 'white king' }).click();
await p.waitForTimeout(500);
await p.screenshot({ path: `${out}/illegal.png` });
await p.close();

p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
await p.goto(`${base}?sample=3`);
await done(p);
await p.screenshot({ path: `${out}/phone-top.png` });
await p.evaluate(() => {
  window.scrollTo(0, 560);
});
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/phone-board.png` });
await browser.close();
