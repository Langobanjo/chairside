// Browser smoke test of the full demo flow against a running server (pnpm start). Usage: OUT=./shots node e2e/demo-flow.cjs
const { chromium } = require('playwright');
const OUT = process.env.OUT ?? '/tmp';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('http://localhost:3000/');
  await page.screenshot({ path: `${OUT}/01-landing.png`, fullPage: false });
  await page.getByRole('button', { name: /Jordan/ }).click();
  await page.waitForURL(/processing/, { timeout: 20000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${OUT}/02-processing.png` });
  await page.waitForURL(/\/consult\/c_[\w-]+$/, { timeout: 30000 });
  await page.waitForSelector('text=Overall recommendation', { timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/03-results.png`, fullPage: true });
  const consultUrl = page.url();
  await page.getByRole('link', { name: /Open Cut Card/ }).click();
  await page.waitForSelector('text=Say this to your barber');
  await page.screenshot({ path: `${OUT}/04-cutcard.png`, fullPage: true });
  await page.getByRole('button', { name: 'Generate previews' }).click();
  await page.waitForSelector('text=After', { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/05-preview.png` });
  for (const a of ['Left', 'Right', 'Back']) {
    await page.getByRole('button', { name: new RegExp('^' + a) }).click();
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: `${OUT}/06-preview-back.png` });
  const dl = page.waitForEvent('download');
  await page.getByRole('link', { name: 'PDF' }).click();
  const d = await dl; await d.saveAs(`${OUT}/cutcard.pdf`);
  await page.getByRole('button', { name: 'Share link' }).click();
  const shareText = await page.locator('span.font-mono', { hasText: '/card/' }).textContent({ timeout: 5000 });
  console.log('share', shareText);
  // Shared card in a fresh context (no session)
  const anon = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
  await anon.goto(shareText.trim());
  await anon.waitForSelector('text=Say this to your barber');
  await anon.screenshot({ path: `${OUT}/07-shared-mobile.png`, fullPage: true });
  const imgs = await anon.locator('img').count();
  console.log('shared card img count', imgs);
  // Barber mode
  await page.getByRole('button', { name: 'Show my barber' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08-barber-mode.png` });
  await page.getByRole('button', { name: 'Close' }).click();
  // Mobile results
  const mob = await (await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await ctx.storageState() })).newPage();
  await mob.goto(consultUrl);
  await mob.waitForSelector('text=Overall recommendation');
  await mob.waitForTimeout(1200);
  await mob.screenshot({ path: `${OUT}/09-results-mobile.png` });
  // Capture page renders (vision models may not load offline)
  await page.goto('http://localhost:3000/consult/new');
  await page.screenshot({ path: `${OUT}/10-consent.png`, fullPage: true });
  console.log('errors', JSON.stringify(errors.slice(0, 10)));
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
