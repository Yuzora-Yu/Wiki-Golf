import { chromium, devices } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const site = 'https://yuzora-yu.github.io/Wiki-Golf/';
const backend = 'https://yu-zora-wiki-golf.rikai-829.workers.dev';
const testDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
const output = path.join(root, `development_notes/${testDay}/validation`);
await fs.mkdir(output, { recursive: true });
const deadline = Date.now() + 300000;
let published = false;
while (Date.now() < deadline) {
  const response = await fetch(site, { headers: { 'Cache-Control': 'no-cache' } });
  const html = await response.text();
  if (response.ok && html.includes('./assets/index-') && !html.includes('/src/main.ts')) {
    published = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 4000));
}
assert(published, 'GitHub Pages did not publish the Vite build within five minutes');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = [];
const apiOrigins = new Set();
const sockets = new Set();
const cases = [];
function observe(page) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/api/'))
      apiOrigins.add(new URL(request.url()).origin);
  });
  page.on('websocket', (ws) => sockets.add(new URL(ws.url()).origin));
}
async function course(page) {
  await page.locator('[name=start]').fill('富士山');
  await page.locator('[name=goal]').fill('日本');
  await page.locator('[name=timeLimit]').selectOption('0');
}
async function finish(page) {
  await page
    .locator('#wiki-body a[data-wiki-title="日本"]')
    .first()
    .waitFor({ state: 'visible', timeout: 45000 });
  await page.locator('#countdown').waitFor({ state: 'hidden', timeout: 10000 });
  await page.locator('#wiki-body a[data-wiki-title="日本"]').first().click();
}
async function result(page) {
  await page.locator('.results-card').waitFor({ state: 'visible', timeout: 60000 });
  assert.equal(await page.locator('.result-score strong').textContent(), '1');
}
try {
  const mobile = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1 });
  const page = await mobile.newPage();
  observe(page);
  await page.goto(site, { waitUntil: 'domcontentloaded' });
  await page.locator('#setup').waitFor();
  assert(await page.locator('h1').textContent());
  const random = page.waitForResponse((response) => response.url().includes('/api/wiki/random'));
  await page.locator('[data-action=random]').click();
  assert.equal((await random).status(), 200);
  await page.locator('[name=name]').fill('点検スマホ');
  await course(page);
  await page.screenshot({ path: path.join(output, 'pages-mobile-home.png'), fullPage: true });
  await page.locator('.start-button').click();
  await page.locator('#wiki-body a[data-wiki-title="日本"]').first().waitFor({ timeout: 45000 });
  await page.locator('#countdown').waitFor({ state: 'hidden', timeout: 10000 });
  await page
    .locator('#wiki-body img')
    .first()
    .evaluate((img) => img.decode().catch(() => {}));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: path.join(output, 'pages-mobile-article.png'), fullPage: true });
  await finish(page);
  await result(page);
  await page.screenshot({ path: path.join(output, 'pages-mobile-result.png'), fullPage: true });
  cases.push(
    'GitHub Pages mobile: random topics, manual topics, article navigation, one-stroke finish',
  );

  await page.locator('[data-action=new-round]').click();
  await page.locator('[data-mode=cpu]').click();
  await course(page);
  await page.locator('[name=cpuLevel]').selectOption('hard');
  await page.locator('.start-button').click();
  await finish(page);
  await result(page);
  assert(
    (await page.locator('.player-row').filter({ hasText: 'CPU' }).textContent()).includes('ゴール'),
  );
  cases.push('Public CPU plays a real Wikipedia link and finishes');
  await mobile.close();

  const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const phone = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1 });
  const host = await desktop.newPage(),
    guest = await phone.newPage();
  observe(host);
  observe(guest);
  await host.goto(site);
  await host.locator('[data-mode=friends]').click();
  await host.locator('[name=name]').fill('点検ホスト');
  await course(host);
  await host.locator('.start-button').click();
  await host.locator('.room-code strong').waitFor({ timeout: 45000 });
  const code = (await host.locator('.room-code strong').textContent()).trim();
  await guest.goto(site + '?room=' + code);
  await guest.locator('[name=name]').fill('点検ゲスト');
  await guest.locator('#join button').click();
  await guest.locator('.lobby-card').waitFor({ timeout: 30000 });
  await guest.locator('[data-action=ready]').click();
  await host.locator('[data-action=start]:not([disabled])').waitFor();
  await host.locator('[data-action=start]').click();
  await guest.locator('.reader-panel').waitFor();
  await guest.reload();
  await guest.locator('.reader-panel').waitFor({ timeout: 30000 });
  await Promise.all([finish(host), finish(guest)]);
  await Promise.all([result(host), result(guest)]);
  assert.equal(await host.locator('.player-row').count(), 2);
  assert.equal(await guest.locator('.player-row').count(), 2);
  await guest.screenshot({
    path: path.join(output, 'pages-friends-mobile-result.png'),
    fullPage: true,
  });
  cases.push(
    'Public desktop and mobile: invite URL, ready, shared start, reload recovery and both results',
  );
  await desktop.close();
  await phone.close();
  assert.deepEqual([...apiOrigins], [backend]);
  assert(sockets.has(backend.replace('https:', 'wss:')), 'Public WebSocket was not used');
  assert.deepEqual(errors, []);
  const report = {
    status: 'PASS',
    verifiedOn: testDay,
    site,
    backend,
    cases,
    apiOrigins: [...apiOrigins],
    websocketOrigins: [...sockets],
    physicalDeviceTested: false,
    note: 'Independent browser contexts; touch-enabled Android-sized viewport. Not a physical phone test.',
  };
  await fs.writeFile(
    path.join(output, 'public-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
