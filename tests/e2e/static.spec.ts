import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { ROUNDS } from '../../src/shared/catalog';
import { ALL_RIGHT, MIXED_PICKS, NOW, ROUND_SIZE, TODAY, distHtml, index, openAt, playRound, questionsOf, saved, tab } from './helpers';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

function distFiles(dir = DIST): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? distFiles(full) : [full];
  });
}

test.describe('thin delivery, and nothing kept that the player did not make', () => {
  test('playing needs only this site: no third-party requests, and only the selected day is downloaded', async ({ page, baseURL }) => {
    const requests: string[] = [];
    const violations: string[] = [];
    const errors: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        ((window as unknown as { __csp?: string[] }).__csp ??= []).push(`${event.violatedDirective} ${event.blockedURI}`);
      });
    });

    await openAt(page, NOW);
    for (const round of ROUNDS) {
      await page.locator(`.tile[data-round="${round}"], .tiles--small .tile[data-round="${round}"]`).first().tap();
      await playRound(page, questionsOf(TODAY, round), MIXED_PICKS);
      await page.locator('.bar .back').tap();
    }
    violations.push(...(await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])));

    const origin = new URL(baseURL!).origin;
    expect(requests.filter((url) => !url.startsWith(origin)), 'requests to other hosts').toEqual([]);
    // data: the list of days, and the one day being played. Not other days, not the source dataset.
    const data = requests.filter((url) => url.includes('/data/')).map((url) => url.slice(url.indexOf('/data/')));
    expect([...new Set(data)].sort()).toEqual(['/data/days/' + TODAY + '.json', '/data/index.json']);
    expect(requests.some((url) => /facts|ledger|content\//.test(url))).toBe(false);
    // everything else is the page, one script, one stylesheet, fonts and the icon
    const kinds = new Set(requests.map((url) => url.split('?')[0]!.split('.').pop()));
    for (const kind of kinds) expect(['json', 'js', 'css', 'woff2', 'svg', '1:4173/', 'html'].some((ok) => kind === ok || kind!.endsWith('/'))).toBe(true);
    expect(violations).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('the only thing kept in the browser is the game’s own record, and nothing in it says who is playing', async ({ page, context }) => {
    await openAt(page, NOW);
    // nothing is written until something is played
    expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    await page.locator('.tile[data-round="nba"]').tap();
    await playRound(page, questionsOf(TODAY, 'nba'), ALL_RIGHT);
    const stored = await page.evaluate(async () => ({
      cookie: document.cookie,
      local: Object.keys(window.localStorage),
      session: window.sessionStorage.length,
      databases: (await window.indexedDB.databases()).length,
      workers: (await navigator.serviceWorker.getRegistrations()).length,
      caches: (await window.caches.keys()).length,
    }));
    expect(stored).toEqual({ cookie: '', local: ['dsp.v1'], session: 0, databases: 0, workers: 0, caches: 0 });
    expect(await context.cookies()).toEqual([]);

    // what is in it: answers, results and the streak, and nothing else
    const record = (await saved(page))!;
    expect(Object.keys(record).sort()).toEqual(['active', 'bestStreak', 'days', 'packs', 'totals', 'v']);
    expect(record.days[TODAY]!.done).toEqual({ 'round:nba': { score: ROUND_SIZE, max: ROUND_SIZE, on: TODAY } });
    expect(record.days[TODAY]!.state).toEqual({ 'round:nba': { answers: expect.any(Array), hits: Array(ROUND_SIZE).fill(true) } });
    expect(record.active).toEqual([TODAY]);
    const text = JSON.stringify(record);
    expect(text.length).toBeLessThan(600);
    expect(text).not.toMatch(/user|name|email|device|agent|token|uuid|\bid\b/i);
  });

  test('everything saved can be erased from the record book', async ({ page }) => {
    await openAt(page, NOW);
    await page.locator('.tile[data-round="nhl"]').tap();
    await playRound(page, questionsOf(TODAY, 'nhl'), ALL_RIGHT);
    // and a Sudden Death run that ends at once, without leaving the page (so it is also held in memory)
    await page.locator('.bar .back').tap();
    await tab(page, 'arcade');
    await page.locator('.mode[data-mode="streak"]').tap();
    const first = await page.locator('.sheet[data-qid]').getAttribute('data-qid');
    for (let i = 0; i < 40 && (await page.locator('.result--streak').count()) === 0; i += 1) {
      await page.locator('.choice[data-choice="1"]').click();
      await expect(page.locator('.reveal')).toBeVisible();
      await page.clock.fastForward(500);
      await page.locator('[data-next]').click();
    }
    await expect(page.locator('.result--streak')).toBeVisible();
    await page.locator('.bar .back').tap();
    await page.locator('.streak-chip').tap();
    await expect(page.locator('.records')).toHaveAttribute('data-streak', '1');
    await expect(page.locator('.ledger__row')).toHaveCount(2);
    await expect(page.locator('[data-erase-yes]')).toBeHidden();
    await page.locator('[data-erase]').click();
    // a second, deliberate tap is needed, and backing out changes nothing
    await page.locator('[data-erase-no]').click();
    await expect(page.locator('.records')).toHaveAttribute('data-streak', '1');
    await page.locator('[data-erase]').click();
    await page.locator('[data-erase-yes]').click();
    await expect(page.locator('.records')).toHaveAttribute('data-streak', '0');
    await expect(page.locator('.ledger__row')).toHaveCount(0);
    await expect(page.locator('[data-erase]')).toBeDisabled();
    expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    // without reloading: what the page still held in memory is gone too, and nothing writes itself back
    await page.locator('.bar .back').tap();
    await expect(page.locator('.tile[data-round="nhl"]')).toContainText('Play 5 questions');
    await expect(page.locator('.streak-chip')).toHaveAttribute('data-streak', '0');
    await expect(page.locator('.mode[data-mode="streak"]')).not.toHaveClass(/is-done/);
    await page.locator('.mode[data-mode="streak"]').tap();
    await expect(page.locator('.round--streak')).toHaveAttribute('data-question', '1');
    await expect(page.locator('.round--streak')).toHaveAttribute('data-practice', 'false');
    await expect(page.locator('.sheet[data-qid]')).toHaveAttribute('data-qid', first!);
    expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    await page.locator('.bar .back').tap();
    await tab(page, 'daily');
    await page.locator('.tile[data-round="nhl"]').tap();
    await expect(page.locator('.round')).toHaveAttribute('data-question', '1');
  });

  test('the game still plays when the browser refuses to store anything', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openAt(page, NOW);
    await page.locator('.tile[data-round="nfl"]').tap();
    await playRound(page, questionsOf(TODAY, 'nfl'), ALL_RIGHT);
    await expect(page.locator('.result')).toHaveAttribute('data-score', String(ROUND_SIZE));
    // results last for the visit
    await page.locator('.bar .back').tap();
    await expect(page.locator('.tile[data-round="nfl"]')).toContainText(`You got ${ROUND_SIZE} of ${ROUND_SIZE}`);
    await expect(page.locator('.streak-chip')).toHaveAttribute('data-streak', '1');
    await page.locator('.streak-chip').tap();
    await expect(page.locator('.records')).toContainText('This browser is not letting the game save anything');
    expect(errors).toEqual([]);
  });

  test('the built page carries a policy that only allows its own files', async ({ page }) => {
    const html = distHtml();
    const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).not.toMatch(/https?:|unsafe-inline|unsafe-eval|\*/);
    // and the browser enforces it: a request to another host is refused
    await openAt(page, NOW);
    const blocked = await page.evaluate(async () => {
      try {
        await fetch('https://example.com/');
        return false;
      } catch {
        return true;
      }
    });
    expect(blocked).toBe(true);
  });

  test('the output is plain files: no secrets, no server code, no trackers, no source dataset', () => {
    const files = distFiles();
    const relative = files.map((file) => file.slice(DIST.length + 1)).sort();
    expect(relative).toContain('index.html');
    expect(relative).toContain('data/index.json');
    expect(relative).toContain('licenses.txt');
    expect(relative.filter((file) => file.startsWith('data/days/'))).toHaveLength(index.days.length);
    // only static file types
    for (const file of relative) expect(file, file).toMatch(/\.(html|js|css|json|svg|woff2|txt)$/);
    expect(relative.some((file) => /facts|ledger|blocklist|\.map$|\.env/.test(file))).toBe(false);

    const text = files.filter((file) => /\.(html|js|css)$/.test(file)).map((file) => readFileSync(file, 'utf8')).join('\n');
    // one entry in local storage holds the player's own record (see store.ts); no other storage, and no tracking API
    expect(text.match(/localStorage/g) ?? []).toHaveLength(1);
    expect(text).not.toMatch(/sessionStorage|indexedDB|document\.cookie|serviceWorker|sendBeacon/);
    expect(text).not.toMatch(/google-analytics|googletagmanager|gtag\(|segment\.com|plausible|mixpanel|hotjar|facebook\.net|doubleclick/i);
    // nothing that looks like a credential (the party game's "secret word" is not one)
    expect(text).not.toMatch(/api[_-]?key|(client|app)[_-]?secret|secret[_-]?key|(access|auth|refresh)[_-]?token|bearer\s|password|authorization/i);
    // every absolute link is one a player chooses to open: sources and licenses
    const hosts = new Set([...text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((match) => match[1]!.toLowerCase()));
    hosts.delete('www.w3.org'); // SVG and XHTML namespace names, never fetched
    expect([...hosts].sort()).toEqual(['creativecommons.org', 'github.com']);
    // the bundle stays small enough to feel instant
    const script = files.filter((file) => file.endsWith('.js'));
    expect(script).toHaveLength(1);
    expect(statSync(script[0]!).size).toBeLessThan(165_000); // about 46 KB over the wire: the rounds, six daily games, the arcade, packs and two party games
  });

  test('a missing file is a plain 404, with no fallback to the app', async ({ request }) => {
    const missing = await request.get('./data/days/1999-01-01.json');
    expect(missing.status()).toBe(404);
    const deep = await request.get('./some/unknown/path');
    expect(deep.status()).toBe(404);
    expect(await deep.text()).toContain('Daily Sports Picks');
    const day = await request.get(`./data/days/${TODAY}.json`);
    expect(day.status()).toBe(200);
    expect(day.headers()['content-type']).toContain('application/json');
  });
});
