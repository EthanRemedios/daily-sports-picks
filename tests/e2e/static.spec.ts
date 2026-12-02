import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { ROUNDS } from '../../src/shared/catalog';
import { ALL_RIGHT, MIXED_PICKS, NOW, TODAY, distHtml, index, openAt, playRound, questionsOf } from './helpers';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

function distFiles(dir = DIST): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? distFiles(full) : [full];
  });
}

test.describe('thin, stateless delivery', () => {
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

  test('nothing is stored in the browser after playing', async ({ page, context }) => {
    await openAt(page, NOW);
    await page.locator('.tile[data-round="nba"]').tap();
    await playRound(page, questionsOf(TODAY, 'nba'), ALL_RIGHT);
    const stored = await page.evaluate(async () => ({
      cookie: document.cookie,
      local: window.localStorage.length,
      session: window.sessionStorage.length,
      databases: (await window.indexedDB.databases()).length,
      workers: (await navigator.serviceWorker.getRegistrations()).length,
      caches: (await window.caches.keys()).length,
    }));
    expect(stored).toEqual({ cookie: '', local: 0, session: 0, databases: 0, workers: 0, caches: 0 });
    expect(await context.cookies()).toEqual([]);
    expect((await context.storageState()).origins).toEqual([]);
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
    // storage and tracking APIs are simply not used
    expect(text).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|serviceWorker|sendBeacon/);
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
    expect(statSync(script[0]!).size).toBeLessThan(90_000); // about 23 KB over the wire, daily rounds and all four arcade modes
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
