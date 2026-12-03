import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { formatDayLong, formatDayShort } from '../../src/shared/dates';
import { EXTRAS_FILES } from '../../src/shared/extras';
import { NOW, TODAY, index, tab, playStatLine } from './helpers';

/**
 * `npm run preview:single` packs the build and its published days into one
 * HTML file for demos. It must play exactly like the hosted site, opened
 * straight from disk with no server at all.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test.describe('single-file preview copy', () => {
  let file = '';

  test.beforeAll(() => {
    file = join(mkdtempSync(join(tmpdir(), 'dsp-single-')), 'preview.html');
    execFileSync('node', [join(ROOT, 'scripts', 'single-file.mjs'), join(ROOT, 'dist'), file], { stdio: 'pipe' });
  });

  test('is one file with every published day inside and no references to other local files', () => {
    const html = readFileSync(file, 'utf8');
    for (const day of index.days) expect(html).toContain(`data/days/${day}.json`);
    for (const version of index.extras ?? []) for (const name of EXTRAS_FILES) expect(html).toContain(`data/extras/${version.id}/${name}.json`);
    expect(html).not.toMatch(/(src|href)="\.\//);
    expect(html).not.toMatch(/url\((?!["']?data:)/); // fonts travel inside the file
    expect(html).not.toContain('Content-Security-Policy');
    const hosts = new Set([...html.matchAll(/(?:src|href)="https?:\/\/([^/"]+)/g)].map((match) => match[1]));
    expect([...hosts].sort()).toEqual(['creativecommons.org', 'fonts.googleapis.com', 'github.com']);
  });

  test('plays from disk with no server: lineup, a full round, the result and the archive', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.route(/^https?:\/\//, (route) => route.abort()); // fonts are optional; nothing else may be needed
    await page.clock.install({ time: new Date(NOW) });
    await page.goto(pathToFileURL(file).href);

    await expect(page.locator('.masthead__date')).toHaveText(formatDayLong(TODAY));
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(3);
    await page.locator('.mode[data-mode="statline"]').tap();
    await playStatLine(page, 0);
    await expect(page.locator('.share__text')).toHaveValue(new RegExp(`^The Daily Tally: Stat Line\\n${formatDayShort(TODAY)}\\n`));
    // a pick is a different list, and it is inside the file too
    await page.locator('.pickbar [data-pick="league:nfl"]').tap();
    await expect(page.locator('.statline')).toHaveAttribute('data-league', 'nfl');

    await page.locator('.bar .back').tap();
    await expect(page.locator('.mode[data-mode="statline"]')).toContainText('NFL');
    await page.getByRole('link', { name: 'Earlier lineups' }).tap();
    await expect(page.locator('.days__link')).toHaveCount(3);

    // nothing but the page itself and the optional font stylesheet was asked for
    const outside = requests.filter((url) => !url.startsWith('file:'));
    expect(outside.every((url) => url.startsWith('https://fonts.googleapis.com/')), outside.join('\n')).toBe(true);
    expect(requests.filter((url) => url.startsWith('file:'))).toHaveLength(1);
  });

  test('the party games play from disk too: Imposter and Big Board', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.route(/^https?:\/\//, (route) => route.abort());
    await page.clock.install({ time: new Date(NOW) });
    await page.goto(pathToFileURL(file).href);

    await tab(page, 'party');
    await page.locator('.mode[data-mode="imposter"]').tap();
    await page.locator('[data-deal]').tap();
    await expect(page.locator('.party--pass .seat')).toHaveCount(4);
    await page.locator('.bar .back').tap();
    await page.locator('.mode[data-mode="grid"]').tap();
    await page.locator('[data-start]').click();
    await page.locator('[data-cell="0:0"]').click();
    await page.locator('[data-show]').click();
    await expect(page.locator('[data-answer]')).toBeVisible();

    expect(requests.filter((url) => url.startsWith('file:'))).toHaveLength(1);
  });

  test('the daily games and the party games play from disk, and progress is kept', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.route(/^https?:\/\//, (route) => route.abort());
    await page.clock.install({ time: new Date(NOW) });
    await page.goto(pathToFileURL(file).href);
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(3);

    await page.locator('.mode[data-mode="statline"]').tap();
    await playStatLine(page, 2);
    await page.locator('.bar .back').tap();
    await expect(page.locator('.mode[data-mode="statline"]')).toHaveClass(/is-done/);
    await expect(page.locator('.streak-chip')).toHaveAttribute('data-streak', '1');

    for (const [mode, landmark] of [['rare', '[data-begin]'], ['nameplate', '.key'], ['closest', '[data-start]'], ['grid', '[data-start]']] as const) {
      if (mode === 'closest') await tab(page, 'party');
      await page.locator(`.mode[data-mode="${mode}"]`).tap();
      await expect(page.locator(landmark).first()).toBeVisible();
      await page.locator('.bar .back').tap();
    }
    await page.locator('[data-tab="party"]').click();
    await page.locator('.mode[data-mode="grid"]').tap();
    await page.locator('[data-start]').click();
    await expect(page.locator('.board-grid__cell')).toHaveCount(12);

    // opened again from disk, the finished game is still finished
    await page.goto(pathToFileURL(file).href);
    await expect(page.locator('.mode[data-mode="statline"]')).toHaveClass(/is-done/);
    expect(requests.filter((url) => url.startsWith('file:'))).toHaveLength(2);
  });
});
