import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { askLine } from '../../src/copy';
import { formatDayLong, formatDayShort } from '../../src/shared/dates';
import { EXTRAS_FILES } from '../../src/shared/extras';
import { MIXED_PICKS, NOW, TODAY, index, playRound, questionsOf, tab } from './helpers';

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
    await expect(page.locator('.tiles a.tile')).toHaveCount(4);
    await page.locator('.tile[data-round="mixed"]').tap();
    const questions = questionsOf(TODAY, 'mixed');
    await expect(page.locator('.sheet__ask')).toHaveText(askLine(questions[0]!));
    await playRound(page, questions, MIXED_PICKS);
    await expect(page.locator('.result')).toHaveAttribute('data-score', '3');
    await expect(page.locator('.share__text')).toHaveValue(new RegExp(`Daily Sports Picks: Mixed\\n${formatDayShort(TODAY)}\\n🟩⬛🟩🟩⬛ 3/5\\n.*day=${TODAY}&round=mixed$`));

    await page.locator('.bar .back').tap();
    await expect(page.locator('.tile[data-round="mixed"]')).toContainText('You got 3 of 5');
    await page.getByRole('link', { name: 'Earlier lineups' }).tap();
    await expect(page.locator('.days__link')).toHaveCount(3);

    // nothing but the page itself and the optional font stylesheet was asked for
    const outside = requests.filter((url) => !url.startsWith('file:'));
    expect(outside.every((url) => url.startsWith('https://fonts.googleapis.com/')), outside.join('\n')).toBe(true);
    expect(requests.filter((url) => url.startsWith('file:'))).toHaveLength(1);
  });

  test('the arcade plays from disk too: Sudden Death, Mystery Player and Imposter', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.route(/^https?:\/\//, (route) => route.abort());
    await page.clock.install({ time: new Date(NOW) });
    await page.goto(pathToFileURL(file).href);

    await tab(page, 'arcade');
    await page.locator('.mode[data-mode="streak"]').tap();
    await expect(page.locator('.round--streak')).toHaveAttribute('data-question', '1');
    await page.locator('.choice').first().tap();
    await expect(page.locator('.reveal')).toBeVisible();

    await page.locator('.bar .back').tap();
    await page.locator('.mode[data-mode="mystery"]').tap();
    await page.locator('.mystery--pick .tile[data-league="nfl"]').tap();
    await page.locator('[data-clue="position"]').tap();
    await expect(page.locator('.mystery')).toHaveAttribute('data-points', '90');

    await page.locator('.bar .back').tap();
    await tab(page, 'party');
    await page.locator('.mode[data-mode="imposter"]').tap();
    await page.locator('[data-deal]').tap();
    await expect(page.locator('.party--pass .seat')).toHaveCount(4);

    expect(requests.filter((url) => url.startsWith('file:'))).toHaveLength(1);
  });

  test('the daily games, the special, the packs and Closest Wins play from disk, and progress is kept', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.route(/^https?:\/\//, (route) => route.abort());
    await page.clock.install({ time: new Date(NOW) });
    await page.goto(pathToFileURL(file).href);
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(6);

    await page.locator('.mode[data-mode="rank"]').tap();
    for (let slot = 1; slot <= 5; slot += 1) await page.locator(`.slot--open[data-slot="${slot}"]`).click();
    await expect(page.locator('.result--rank')).toBeVisible();
    await page.locator('.bar .back').tap();
    await expect(page.locator('.mode[data-mode="rank"]')).toHaveClass(/is-done/);
    await expect(page.locator('.streak-chip')).toHaveAttribute('data-streak', '1');

    for (const [mode, landmark] of [['cuts', '[data-guess]'], ['squads', '.grid__tile'], ['bust', '[data-take]'], ['nameplate', '.key'], ['special', '.choice'], ['closest', '[data-start]']] as const) {
      if (mode === 'closest') await tab(page, 'party');
      await page.locator(`.mode[data-mode="${mode}"]`).tap();
      await expect(page.locator(landmark).first()).toBeVisible();
      await page.locator('.bar .back').tap();
    }
    await tab(page, 'arcade');
    await page.locator('.mode[data-mode="pack"]').tap();
    await expect(page.locator('.packcard')).toHaveCount(7);
    await page.locator('.packcard').first().tap();
    await page.locator('.setrow').first().tap();
    await expect(page.locator('.round--quiz')).toHaveAttribute('data-question', '1');

    // opened again from disk, the finished game is still finished
    await page.goto(pathToFileURL(file).href);
    await expect(page.locator('.mode[data-mode="rank"]')).toHaveClass(/is-done/);
    expect(requests.filter((url) => url.startsWith('file:'))).toHaveLength(2);
  });
});
