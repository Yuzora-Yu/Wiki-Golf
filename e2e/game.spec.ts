import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
const testDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
const output = `development_notes/${testDay}/validation`;
test('built assets work at root and future GAMES prefix with security headers', async ({
  page,
}) => {
  for (const prefix of ['/', '/games/wiki-golf/']) {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') violations.push(m.text());
    });
    const response = await page.goto('http://127.0.0.1:8787' + prefix);
    expect(response?.headers()['content-security-policy']).toContain('thumb.wikimedia.org');
    await expect(page.locator('h1')).toContainText('ゴールへ');
    await page.locator('[data-action=rules]').click();
    await expect(page.locator('dialog')).toBeVisible();
    await page.getByRole('button', { name: '閉じる ×' }).click();
    expect(
      violations.filter((t) => t.includes('Content Security Policy') || t.includes('MIME')),
    ).toEqual([]);
  }
});
async function course(page: Page) {
  await page.locator('[name=start]').fill('富士山');
  await page.locator('[name=goal]').fill('日本');
  await page.locator('[name=timeLimit]').selectOption('0');
}
async function finish(page: Page) {
  await expect(page.locator('#wiki-body a[data-wiki-title="日本"]').first()).toBeVisible({
    timeout: 45000,
  });
  await expect(page.locator('#countdown')).toBeHidden({ timeout: 10000 });
  await page.locator('#wiki-body a[data-wiki-title="日本"]').first().click();
}
test.beforeAll(async () => {
  await fs.mkdir(output, { recursive: true });
});
test('responsive first screen and settings, including 320px mobile', async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto('/');
    await expect(page.locator('h1')).toContainText('ゴールへ');
    await expect(page.locator('[data-mode=solo]')).toHaveAttribute('aria-selected', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width + 1,
    );
    await page.screenshot({ path: `${output}/home-${width}.png`, fullPage: true });
  }
  await page.locator('[data-mode=friends]').click();
  await expect(page.locator('[name=maxPlayers]')).toBeVisible();
  await page.locator('[name=maxPlayers]').selectOption('8');
  await page.locator('[data-action=rules]').click();
  await expect(page.locator('dialog')).toBeVisible();
  await page.getByRole('button', { name: '閉じる ×' }).click();
});
test('real Wikipedia solo round, malicious jump rejection, reload and result', async ({ page }) => {
  await page.goto('/');
  await course(page);
  await page.locator('.start-button').click();
  await expect(page.locator('.reader-panel')).toBeVisible({ timeout: 50000 });
  await expect(page.locator('#wiki-body')).toContainText('富士山', { timeout: 40000 });
  await expect(page.locator('#wiki-body img[src*="wikimedia.org"]').first()).toBeAttached();
  const session = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem('wiki-golf-session')!),
  );
  const state = (
    await (
      await page.request.get(`/api/rooms/${session.code}/state`, {
        headers: { Authorization: 'Bearer ' + session.token },
      })
    ).json()
  ).state;
  await expect(page.locator('#countdown')).toBeHidden({ timeout: 10000 });
  const jump = await page.request.post(`/api/rooms/${session.code}/move`, {
    headers: { Authorization: 'Bearer ' + session.token },
    data: { target: 'アイスクリーム', round: state.round, from: state.start.pageid },
  });
  expect(jump.status()).toBe(403);
  await page.locator('[data-action=expand]').click();
  await expect(page.locator('.reader-expanded')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.reader-expanded')).toHaveCount(0);
  await expect(page.locator('[data-action=expand]')).toHaveText('拡大');
  await page.reload();
  await expect(page.locator('#wiki-body')).toContainText('富士山', { timeout: 40000 });
  await page.screenshot({ path: `${output}/solo-article.png`, fullPage: true });
  await finish(page);
  await expect(page.locator('.results-card h1')).toHaveText('ナイスゴール！', { timeout: 40000 });
  await expect(page.locator('.result-score strong')).toHaveText('1');
  await page.screenshot({ path: `${output}/solo-result.png`, fullPage: true });
});
test('article HTML is sanitized and cannot inject game controls or external navigation', async ({
  page,
}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { articleFragment } = await import('/src/article.ts');
    const fragment = articleFragment({
      title: '試験',
      pageid: 1,
      revision: 1,
      source: 'https://ja.wikipedia.org/',
      links: ['日本'],
      html: '<script>window.evil=1</script><iframe src="https://attacker.test"></iframe><a href="javascript:alert(1)">危険</a><a data-action="confirm-exit" href="/wiki/日本">日本</a><img src="https://attacker.test/x" onerror="window.evil=1"><img src="//thumb.wikimedia.org/example.png" onerror="window.evil=1">',
    });
    const div = document.createElement('div');
    div.append(fragment);
    return {
      scripts: div.querySelectorAll('script,iframe,[data-action],[onerror]').length,
      images: [...div.querySelectorAll('img')].map((i) => i.src),
      links: [...div.querySelectorAll('a')].map((a) => ({
        href: a.getAttribute('href'),
        title: a.dataset.wikiTitle,
      })),
    };
  });
  expect(result.scripts).toBe(0);
  expect(result.images).toEqual(['https://thumb.wikimedia.org/example.png']);
  expect(result.links).toEqual([{ href: '#', title: '日本' }]);
});
test('two independent browsers share a room, simultaneous start and real-link results', async ({
  browser,
}) => {
  const hostContext = await browser.newContext(),
    guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const host = await hostContext.newPage(),
    guest = await guestContext.newPage();
  await host.goto('/');
  await host.locator('[data-mode=friends]').click();
  await host.locator('[name=name]').fill('ホスト');
  await course(host);
  await host.locator('.start-button').click();
  await expect(host.locator('.room-code strong')).toBeVisible({ timeout: 45000 });
  const code = (await host.locator('.room-code strong').innerText()).trim();
  await guest.goto('/?room=' + code);
  await guest.locator('[name=name]').fill('ゲスト');
  await guest.locator('#join button').click();
  await expect(guest.locator('.lobby-card')).toBeVisible({ timeout: 20000 });
  await guest.locator('[data-action=ready]').click();
  await expect(host.locator('#scoreboard .player-row')).toHaveCount(2);
  await expect(host.locator('[data-action=start]')).toBeEnabled();
  await guest.screenshot({ path: `${output}/friends-lobby-mobile.png`, fullPage: true });
  await host.locator('[data-action=start]').click();
  await expect(guest.locator('.reader-panel')).toBeVisible({ timeout: 20000 });
  await finish(host);
  await expect(host.locator('.finished-note')).toBeVisible({ timeout: 40000 });
  await guest.reload();
  await expect(guest.locator('#wiki-body')).toContainText('富士山', { timeout: 40000 });
  await finish(guest);
  await expect(host.locator('.results-card')).toBeVisible({ timeout: 40000 });
  await expect(guest.locator('.results-card')).toBeVisible();
  await expect(host.locator('.player-row')).toHaveCount(2);
  await guest.screenshot({ path: `${output}/friends-result-mobile.png`, fullPage: true });
  await hostContext.close();
  await guestContext.close();
});
test('CPU takes a real Wikipedia link and finishes, without a paid AI service', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('[data-mode=cpu]').click();
  await course(page);
  await page.locator('[name=cpuLevel]').selectOption('hard');
  await page.locator('.start-button').click();
  await expect(page.locator('.reader-panel')).toBeVisible({ timeout: 40000 });
  await finish(page);
  await expect(page.locator('.results-card')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.player-row').filter({ hasText: 'CPU' })).toContainText('ゴール');
  await page.screenshot({ path: `${output}/cpu-result.png`, fullPage: true });
});

test('eight independent sessions start together and retain every concurrent finish', async ({
  browser,
  request,
}) => {
  const response = await request.post('/api/rooms', {
    data: {
      name: '参加者1',
      start: '富士山',
      goal: '日本',
      settings: {
        mode: 'friends',
        ranking: 'time',
        timeLimit: 0,
        maxPlayers: 8,
        cpuLevel: 'normal',
      },
    },
  });
  expect(response.status()).toBe(201);
  const created = await response.json(),
    code = created.state.code,
    tokens: string[] = [created.token];
  for (let i = 2; i <= 8; i++) {
    const joined = await (
      await request.post(`/api/rooms/${code}/join`, { data: { name: `参加者${i}` } })
    ).json();
    expect(joined.ok).toBe(true);
    tokens.push(joined.token);
  }
  expect(
    (await request.post(`/api/rooms/${code}/join`, { data: { name: '定員外' } })).status(),
  ).toBe(409);
  const contexts = await Promise.all(tokens.map(() => browser.newContext()));
  const pages: Page[] = [];
  try {
    for (let i = 0; i < contexts.length; i++) {
      await contexts[i].addInitScript(
        ({ code, token }) =>
          sessionStorage.setItem('wiki-golf-session', JSON.stringify({ code, token })),
        { code, token: tokens[i] },
      );
      pages.push(await contexts[i].newPage());
      await pages[i].goto('/?room=' + code);
      await expect(pages[i].locator('.lobby-card')).toBeVisible();
      if (i > 0) await pages[i].locator('[data-action=ready]').click();
    }
    await expect(pages[0].locator('[data-action=start]')).toBeEnabled();
    await pages[0].locator('[data-action=start]').click();
    await Promise.all(pages.map((p) => expect(p.locator('.reader-panel')).toBeVisible()));
    await Promise.all(pages.map(finish));
    await Promise.all(pages.map((p) => expect(p.locator('.results-card')).toBeVisible()));
    for (const p of pages) {
      await expect(p.locator('.player-row')).toHaveCount(8);
      expect(await p.locator('.player-row').filter({ hasText: 'ゴール' }).count()).toBe(8);
    }
    await pages[0].screenshot({ path: `${output}/eight-player-result.png`, fullPage: true });
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
