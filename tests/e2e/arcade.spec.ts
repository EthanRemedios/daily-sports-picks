import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { HOLD_MS } from '../../src/modes/imposter';
import type { PartySet } from '../../src/shared/extras';
import { NOW, TODAY, index, openAt, tab } from './helpers';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const VERSION = index.extras![0]!;
const extras = <T>(name: string): T => JSON.parse(readFileSync(join(DIST, 'data', 'extras', VERSION.id, `${name}.json`), 'utf8')) as T;
const party = extras<PartySet>('party');

test.describe('party shelf', () => {
  test('offers the three party games, and their data is fetched only when a game is opened', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await openAt(page, NOW);
    await expect(page.locator('[data-panel="party"]')).toBeHidden();
    await tab(page, 'party');
    await expect(page.locator('[data-panel="daily"]')).toBeHidden();
    await expect(page.locator('nav[aria-label="Party games"] a.mode')).toHaveCount(3);
    await expect(page.locator('.mode[data-mode="grid"]')).toContainText('Big Board');
    expect(requests.filter((path) => path.includes('/extras/') || path.includes('grid.json'))).toEqual([]);
    await page.locator('.mode[data-mode="grid"]').tap();
    await expect(page.locator('.party--setup')).toBeVisible();
    expect(requests.filter((path) => path.includes('/extras/') || path.includes('grid.json'))).toEqual(['/data/daily/d1/grid.json']);
    // party games carry no date
    expect(new URL(page.url()).search).toBe('?mode=grid');
  });

  test('an unknown game gets a clear message', async ({ page }) => {
    await openAt(page, NOW, './?mode=overtime');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('That link does not match a lineup');
    await expect(page.locator('.notice__body')).toContainText('is not a game');
    await page.goto(`./?mode=statline&league=mlb`);
    await expect(page.locator('.notice__body')).toContainText('is not a league');
    await page.getByRole('link', { name: 'Go to today’s lineup' }).tap();
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', TODAY);
  });
});

test.describe('imposter', () => {
  /** Press and hold a name for long enough to turn the card over. Leaves the button held. */
  async function hold(page: Page, seat: number): Promise<void> {
    const box = (await page.locator(`.seat[data-seat="${seat}"]`).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.clock.runFor(HOLD_MS + 20);
  }

  test('setup: three to six players, and two imposters only from five', async ({ page }) => {
    await openAt(page, NOW, './?mode=imposter');
    const count = page.locator('[data-count]');
    await expect(count).toHaveText('4');
    await expect(page.locator('[data-name]')).toHaveCount(4);
    await expect(page.locator('[data-imposters="1"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-imposters="2"]')).toBeDisabled();

    await page.locator('[data-less]').click();
    await expect(count).toHaveText('3');
    await expect(page.locator('[data-less]')).toBeDisabled();
    await expect(page.locator('[data-name]')).toHaveCount(3);

    // names typed so far survive a change in the number of players
    await page.locator('[data-name="0"]').fill('Sam');
    for (let i = 0; i < 3; i += 1) await page.locator('[data-more]').click();
    await expect(count).toHaveText('6');
    await expect(page.locator('[data-more]')).toBeDisabled();
    await expect(page.locator('[data-name]')).toHaveCount(6);
    await expect(page.locator('[data-name="0"]')).toHaveValue('Sam');
    await expect(page.locator('[data-imposters="2"]')).toBeEnabled();
    await page.locator('[data-imposters="2"]').click();
    await expect(page.locator('[data-imposters="2"]')).toHaveAttribute('aria-pressed', 'true');

    // dropping below five takes the second imposter away again
    await page.locator('[data-less]').click();
    await page.locator('[data-less]').click();
    await expect(count).toHaveText('4');
    await expect(page.locator('[data-imposters="2"]')).toBeDisabled();
    await expect(page.locator('[data-imposters="1"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a card is open only while its name is held, and each player sees the right thing', async ({ page }) => {
    await openAt(page, NOW, './?mode=imposter');
    await page.locator('[data-more]').click();
    const names = ['Sam', 'Priya', 'Jo', 'Alex', 'Kim'];
    for (const [seat, name] of names.entries()) await page.locator(`[data-name="${seat}"]`).fill(name);
    await page.locator('[data-imposters="2"]').click();
    await page.locator('[data-group="teams"]').click();
    await page.locator('[data-deal]').click();

    await expect(page.locator('.party--pass')).toBeVisible();
    const card = page.locator('[data-card]');
    await expect(card).toHaveAttribute('data-open', 'false');
    await expect(page.locator('[data-ready]')).toBeDisabled();
    const teams = new Map(party.words.filter((word) => word.group === 'teams').map((word) => [word.word, word.hint]));
    const hints = new Set(teams.values());

    // a quick tap is not enough to turn a card over
    const firstSeat = (await page.locator('.seat[data-seat="0"]').boundingBox())!;
    await page.mouse.move(firstSeat.x + 30, firstSeat.y + 20);
    await page.mouse.down();
    await page.clock.runFor(HOLD_MS - 100);
    await page.mouse.up();
    await page.clock.runFor(HOLD_MS);
    await expect(card).toHaveAttribute('data-open', 'false');
    await expect(page.locator('.seat[data-seat="0"]')).toHaveAttribute('data-seen', 'false');

    const words: string[] = [];
    const imposterSeats: number[] = [];
    for (const [seat, name] of names.entries()) {
      await hold(page, seat);
      await expect(card).toHaveAttribute('data-open', 'true');
      const role = (await page.locator('.card__role').textContent())!;
      const text = (await page.locator('.card__text').textContent())!;
      expect(role.startsWith(`${name}, `)).toBe(true);
      if (role.includes('imposter')) {
        imposterSeats.push(seat);
        expect(hints.has(text), `${text} is a hint, not a word`).toBe(true);
      } else {
        words.push(text);
      }
      // letting go hides it and takes the words out of the page
      await page.mouse.up();
      await expect(card).toHaveAttribute('data-open', 'false');
      await expect(page.locator('.card__text')).toHaveText('');
      expect(await page.locator('#app').innerText()).not.toContain(text);
      await expect(page.locator(`.seat[data-seat="${seat}"]`)).toHaveAttribute('data-seen', 'true');
    }
    expect(imposterSeats).toHaveLength(2);
    expect(new Set(words).size, 'everyone else has the same word').toBe(1);
    const word = words[0]!;
    expect(teams.has(word.replaceAll('’', "'"))).toBe(true);
    // both cards look the same from across the table
    await hold(page, imposterSeats[0]!);
    const imposterCard = await card.evaluate((el) => getComputedStyle(el).backgroundColor + getComputedStyle(el).color);
    await page.mouse.up();
    const other = names.findIndex((_, seat) => !imposterSeats.includes(seat));
    await hold(page, other);
    expect(await card.evaluate((el) => getComputedStyle(el).backgroundColor + getComputedStyle(el).color)).toBe(imposterCard);
    await page.mouse.up();

    // talk, vote for the two imposters, reveal
    await expect(page.locator('[data-ready]')).toBeEnabled();
    await page.locator('[data-ready]').click();
    await expect(page.locator('.party--talk')).toBeVisible();
    expect(await page.locator('#app').innerText()).not.toContain(word);
    await expect(page.locator('[data-reveal]')).toBeDisabled();
    for (const seat of imposterSeats) await page.locator(`[data-vote="${seat}"]`).click();
    await expect(page.locator('[data-vote][aria-pressed="true"]')).toHaveCount(2);
    await page.locator('[data-reveal]').click();

    const reveal = page.locator('.party--reveal');
    await expect(reveal).toHaveAttribute('data-outcome', 'group');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The table wins');
    await expect(page.locator('[data-word]')).toHaveText(word);
    await expect(page.locator('[data-result][data-imposter="true"]')).toHaveCount(2);
    for (const seat of imposterSeats) await expect(page.locator(`[data-result="${seat}"]`)).toHaveAttribute('data-imposter', 'true');

    // dealing again keeps the table and changes the word
    await page.locator('[data-again]').click();
    await expect(page.locator('.party--pass')).toBeVisible();
    await expect(page.locator('.seat__name')).toHaveText(names);
    await expect(page.locator('.seat[data-seen="true"]')).toHaveCount(0);
    for (const seat of names.keys()) {
      await hold(page, seat);
      const role = (await page.locator('.card__role').textContent())!;
      const text = (await page.locator('.card__text').textContent())!;
      if (!role.includes('imposter')) expect(text).not.toBe(word);
      await page.mouse.up();
    }
  });

  test('a wrong vote lets the imposter get away, and a card closes if the hold is interrupted', async ({ page }) => {
    await openAt(page, NOW, './?mode=imposter');
    await page.locator('[data-less]').click();
    await page.locator('[data-deal]').click();
    await expect(page.locator('.seat__name')).toHaveText(['Player 1', 'Player 2', 'Player 3']);
    const card = page.locator('[data-card]');

    // the phone locking, a call coming in or a finger sliding off all cover the card
    await hold(page, 0);
    await expect(card).toHaveAttribute('data-open', 'true');
    await page.locator('.seat[data-seat="0"]').dispatchEvent('pointercancel');
    await expect(card).toHaveAttribute('data-open', 'false');
    await page.mouse.up();
    await hold(page, 1);
    await expect(card).toHaveAttribute('data-open', 'true');
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    });
    await expect(card).toHaveAttribute('data-open', 'false');
    await page.mouse.up();

    let imposter = -1;
    for (const seat of [0, 1, 2]) {
      await hold(page, seat);
      if ((await page.locator('.card__role').textContent())!.includes('imposter')) imposter = seat;
      await page.mouse.up();
    }
    expect(imposter).toBeGreaterThanOrEqual(0);
    await page.locator('[data-ready]').click();
    const innocent = (imposter + 1) % 3;
    await page.locator(`[data-vote="${innocent}"]`).click();
    // with one imposter, choosing a second name moves the vote
    await page.locator(`[data-vote="${(imposter + 2) % 3}"]`).click();
    await expect(page.locator('[data-vote][aria-pressed="true"]')).toHaveCount(1);
    await page.locator('[data-reveal]').click();
    await expect(page.locator('.party--reveal')).toHaveAttribute('data-outcome', 'imposter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The imposter got away');
    await expect(page.locator(`[data-result="${imposter}"]`)).toHaveAttribute('data-imposter', 'true');

    // changing players goes back to setup with the names kept
    await page.locator('[data-change]').click();
    await expect(page.locator('.party--setup')).toBeVisible();
    await expect(page.locator('[data-count]')).toHaveText('3');
  });
});
