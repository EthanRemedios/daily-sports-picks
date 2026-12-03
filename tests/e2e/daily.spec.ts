import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { promptsFrom } from '../../src/modes/closest';
import { keyMarks, markGuess, nameplateEntry, newNameplate, guessPlate } from '../../src/modes/nameplate';
import { dayShown } from '../../src/modes/daily';
import { LEAGUE_INFO } from '../../src/shared/catalog';
import { formatDayShort } from '../../src/shared/dates';
import type { ArcadePool } from '../../src/shared/extras';
import { formatNumber } from '../../src/shared/format';
import type { NameplateSet } from '../../src/shared/games';
import type { GridBank } from '../../src/shared/grid';
import { RARE_SECONDS, RARITY } from '../../src/shared/rare';
import { lineCells, statClues } from '../../src/shared/statline';
import { DAILY, NOW, TODAY, dailyList, index, openAt, pinned, playStatLine, rareOn, saved, statlineOn, tab, typeName } from './helpers';

/**
 * The daily games (Stat Line, Rare Finds, Nameplate), the party games and the
 * record book. What each screen should show is worked out from the published
 * files with the same rules the site uses.
 */
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const VERSION = index.extras![0]!;
const extras = <T>(name: string): T => JSON.parse(readFileSync(join(DIST, 'data', 'extras', VERSION.id, `${name}.json`), 'utf8')) as T;
const arcade = extras<ArcadePool>('arcade');
const daily = dailyList;
const shown = dayShown(null);
const DATE = formatDayShort(TODAY);

/** The text a result would share. It is in the page, behind the copy button. */
const shareText = (page: Page): Promise<string> => page.locator('.share__text').inputValue();
const show = (name: string): string => name.replace(/'/g, '’');

test.describe('the daily shelf', () => {
  test('offers Stat Line, Rare Finds and Nameplate, each fixed to its date and pick', async ({ page }) => {
    await openAt(page, NOW);
    const cards = page.locator('.modes--daily a.mode');
    await expect(cards.locator('.mode__name')).toHaveText(['Stat Line', 'Rare Finds', 'Nameplate']);
    await expect(page.locator('.daybar')).toHaveText('Today’s card: 3 to play');
    await expect(page.locator('.streak-chip')).toHaveText('Start a streak: finish any game today');
    for (const mode of ['statline', 'rare', 'nameplate']) {
      await page.goto(`./?mode=${mode}`);
      await expect(page.locator(`[data-mode="${mode}"]`).first()).toBeVisible();
      expect(new URL(page.url()).search, mode).toBe(pinned(mode));
    }
  });

  test('an earlier day keeps its own games, and a day that has not come says when it opens', async ({ page }) => {
    const earlier = index.days[index.days.indexOf(TODAY) - 1]!;
    const tomorrow = index.days[index.days.indexOf(TODAY) + 1]!;
    await openAt(page, NOW, `./?day=${earlier}`);
    await expect(page.locator('h2.shelf')).toHaveText([`Games for ${formatDayShort(earlier)}`]);
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(3);
    await page.locator('.mode[data-mode="statline"]').tap();
    await expect(page.locator('.statline')).toHaveAttribute('data-day', earlier);
    expect(new URL(page.url()).search).toBe(pinned('statline', earlier));
    const theirs = statlineOn(earlier).puzzle;
    await expect(page.locator('.line--lead .line__season')).toContainText(theirs.seasons[0]!.seasonLabel);

    await page.goto(`./?mode=rare&day=${tomorrow}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`This Rare Finds opens ${formatDayShort(tomorrow)}`);
  });

  test('an old link to a retired game says so', async ({ page }) => {
    for (const old of ['cuts', 'squads', 'special', 'streak', 'mystery']) {
      await openAt(page, NOW, `./?mode=${old}&day=${TODAY}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('That game has been retired');
    }
    await page.getByRole('link', { name: 'Go to today’s games' }).tap();
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', TODAY);
  });
});

test.describe('tabs', () => {
  test('two tabs, and the lineup comes back on the tab the last game was opened from', async ({ page }) => {
    await openAt(page, NOW);
    await expect(page.locator('.tabs .tab__name')).toHaveText(['Daily', 'Party']);
    await expect(page.locator('[data-tab="daily"] .tab__badge')).toHaveText('0/3');
    await tab(page, 'party');
    await expect(page.locator('nav[aria-label="Party games"] .mode__name')).toHaveText(['Imposter', 'Closest Wins', 'Big Board']);
    await page.locator('.mode[data-mode="grid"]').tap();
    await expect(page.locator('.party--setup')).toBeVisible();
    await page.locator('.bar .back').tap();
    await expect(page.locator('[data-tab="party"]')).toHaveAttribute('aria-selected', 'true');
    await page.goto('./?mode=rare');
    await page.locator('.bar .back').tap();
    await expect(page.locator('[data-tab="daily"]')).toHaveAttribute('aria-selected', 'true');
    // an earlier day has only its own games: no tabs, and no rounds
    await page.goto(`./?day=${index.days[index.days.indexOf(TODAY) - 1]}`);
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(3);
    await expect(page.locator('.tile')).toHaveCount(0);
    await expect(page.locator('.tabs')).toHaveCount(0);
  });
});

test.describe('Stat Line', () => {
  const { puzzle, answer, names } = statlineOn();
  const clues = statClues(puzzle, answer);

  test('shows the season’s numbers, opens a clue per miss, and is solved by the name', async ({ page }) => {
    await openAt(page, NOW, './?mode=statline');
    await expect(page.locator('.sheet__ask')).toHaveText('Whose season is this?');
    const cells = lineCells(puzzle.kind, puzzle.seasons[0]!);
    await expect(page.locator('.line--lead .line__value')).toHaveText(cells.map((cell) => cell.value));
    await expect(page.locator('.line--lead .line__label')).toHaveText(cells.map((cell) => cell.label));
    await expect(page.locator('.line--lead .line__season')).toContainText(`${puzzle.seasons[0]!.seasonLabel} ${LEAGUE_INFO[puzzle.league].name}`);
    // the name is nowhere on the page yet
    expect(await page.locator('#app').innerText()).not.toContain(answer);
    await expect(page.locator('.clue')).toHaveCount(0);

    const wrong = names.filter((name) => name !== answer);
    await typeName(page, names, wrong[0]!);
    await expect(page.locator('.clue')).toHaveCount(1);
    await expect(page.locator('.clue').first()).toHaveAttribute('data-clue', clues[0]!.kind);
    await typeName(page, names, wrong[1]!);
    await expect(page.locator('.clue')).toHaveCount(2);
    await expect(page.locator('.tried')).toContainText(show(wrong[0]!));
    // a name already tried cannot be picked again
    await page.locator('[data-guess]').fill(wrong[0]!);
    await expect(page.locator(`[data-suggest="${names.indexOf(wrong[0]!)}"]`)).toBeDisabled();
    // carries on after a reload
    await page.reload();
    await expect(page.locator('.clue')).toHaveCount(2);
    await typeName(page, names, answer);

    const result = page.locator('.result--statline');
    await expect(result).toHaveAttribute('data-solved', 'true');
    await expect(result).toHaveAttribute('data-score', '4');
    await expect(page.locator('.sheet__subject')).toHaveText(show(answer));
    await expect(page.locator('.clues--all .clue')).toHaveCount(5);
    expect((await shareText(page)).split('\n')).toEqual(['The Daily Tally: Stat Line', DATE, '📊 🟥🟥🟩⬜⬜⬜ 3/6', `${new URL(page.url()).origin}/${pinned('statline')}`]);
    expect(await shareText(page)).not.toContain(answer);
    const record = await saved(page);
    expect(record!.days[TODAY]!.done!.statline).toEqual({ score: 4, max: 6, on: TODAY });
    await page.goto('./');
    await expect(page.locator('.mode[data-mode="statline"]')).toContainText('Solved in 3');
  });

  test('six misses end it and name the player', async ({ page }) => {
    await openAt(page, NOW, './?mode=statline');
    await playStatLine(page, 6);
    await expect(page.locator('.result--statline')).toHaveAttribute('data-solved', 'false');
    await expect(page.locator('.verdict__text')).toHaveText('Not this time');
    await expect(page.locator('.sheet__subject')).toHaveText(show(answer));
    expect((await shareText(page)).split('\n').at(-2)).toBe('📊 🟥🟥🟥🟥🟥🟥 X/6');
  });
});

test.describe('Rare Finds', () => {
  const { prompts, names } = rareOn();

  test('seven timed prompts; a wrong name costs time, a right one scores by rarity', async ({ page }) => {
    await openAt(page, NOW, './?mode=rare');
    await expect(page.locator('.rare')).toHaveAttribute('data-phase', 'ready');
    await page.locator('[data-begin]').click();
    const first = prompts[0]!;
    const list = names[first.league]!;
    await expect(page.locator('.sheet__ask')).toHaveText(first.text);
    await expect(page.locator('.rare-clock__time')).toHaveText(String(RARE_SECONDS));
    // a wrong name: not on the list, and the clock keeps running
    const rightNames = new Set(first.answers.map(([at]) => list[at]));
    const wrongName = list.find((name) => !rightNames.has(name))!;
    await typeName(page, list, wrongName);
    await expect(page.locator('.plate__status')).toContainText('is not on the list');
    await page.clock.runFor(5_000);
    // at least the five seconds have gone (real time also passes while the test types on a busy machine)
    const after = Number(await page.locator('.rare-clock__time').innerText());
    expect(after).toBeLessThanOrEqual(RARE_SECONDS - 5);
    expect(after).toBeGreaterThan(5);
    // the rarest right answer
    const [deep, rarity] = first.answers.at(-1)!;
    await typeName(page, list, list[deep]!);
    await expect(page.locator('.rare')).toHaveAttribute('data-phase', 'reveal');
    await expect(page.locator('.rarity')).toHaveText(`${RARITY[rarity].name} · +${RARITY[rarity].points}`);
    await expect(page.locator('.hud__note')).toHaveText(`${RARITY[rarity].points} points`);

    // the second prompt runs out of time
    await page.locator('[data-next]').click();
    await expect(page.locator('.sheet__ask')).toHaveText(prompts[1]!.text);
    await page.clock.runFor((RARE_SECONDS + 1) * 1000);
    await expect(page.locator('.verdict__text')).toHaveText('Time ran out');
    await expect(page.locator('.rarity')).toHaveText('No points');

    // a reload in the middle of a prompt does not reset its clock
    await page.locator('[data-next]').click();
    await page.clock.runFor(10_000);
    await page.reload();
    // the clock kept running through the reload: never back to a full 25
    const left = Number(await page.locator('.rare-clock__time').innerText());
    expect(left).toBeLessThanOrEqual(RARE_SECONDS - 10);

    // the rest, each with its most common answer
    for (let i = 2; i < prompts.length; i += 1) {
      if (i > 2) await page.locator('[data-next]').click();
      const prompt = prompts[i]!;
      await expect(page.locator('.sheet__ask')).toHaveText(prompt.text);
      await typeName(page, names[prompt.league]!, names[prompt.league]![prompt.answers[0]![0]]!);
      await expect(page.locator('.rare')).toHaveAttribute('data-phase', 'reveal');
    }
    await page.locator('[data-next]').click();
    const total = RARITY[rarity].points + prompts.slice(2).reduce((sum, prompt) => sum + RARITY[prompt.answers[0]![1]].points, 0);
    await expect(page.locator('.result--rare')).toHaveAttribute('data-score', String(total));
    await expect(page.locator('.recap__row')).toHaveCount(7);
    const lines = (await shareText(page)).split('\n');
    expect(lines[0]).toBe('The Daily Tally: Rare Finds');
    expect(lines[2]).toMatch(new RegExp(`^[🟦🟩🟪🟨⬛]{7} ${total} points$`, 'u'));
  });
});

test.describe('Big Board', () => {
  test('teams pick squares, the host shows the answer and awards it, and the board ends with a winner', async ({ page }) => {
    const grid = JSON.parse(readFileSync(join(DIST, 'data', 'daily', DAILY.id, 'grid.json'), 'utf8')) as GridBank;
    const byId = new Map(grid.questions.map((question) => [question.id, question]));
    await openAt(page, NOW, './?mode=grid');
    expect(new URL(page.url()).search).toBe('?mode=grid');
    await page.locator('[data-name="0"]').fill('Reds');
    await page.locator('[data-name="1"]').fill('Blues');
    await page.locator('[data-start]').click();
    await expect(page.locator('.board-grid__cell')).toHaveCount(12);
    await expect(page.locator('.board-grid__head')).toHaveCount(4);
    await expect(page.locator('.board-grid__row').nth(1).locator('.board-grid__cell')).toHaveText(['100', '100', '100', '100']);
    await expect(page.locator('.board-grid__row').nth(3).locator('.board-grid__cell')).toHaveText(['300', '300', '300', '300']);

    // every square in turn: the answer stays hidden until the host shows it
    let reds = 0;
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 4; column += 1) {
        await page.locator(`[data-cell="${row}:${column}"]`).click();
        await expect(page.locator('.party--question')).toHaveAttribute('data-phase', 'question');
        await expect(page.locator('[data-answer]')).toHaveCount(0);
        const ask = await page.locator('.sheet__ask').innerText();
        await page.locator('[data-show]').click();
        const question = [...byId.values()].find((one) => one.ask === ask.replace(/’/g, "'") || one.ask === ask);
        expect(question, ask).toBeDefined();
        await expect(page.locator('[data-answer]')).toHaveText(question!.answer);
        const team = (row + column) % 3 === 0 ? 0 : (row + column) % 3 === 1 ? 1 : -1;
        if (team === 0) reds += (row + 1) * 100;
        await page.locator(`[data-award="${team}"]`).click();
      }
    }
    await expect(page.locator('.party--final')).toBeVisible();
    await expect(page.locator('.scores__row').first()).toContainText(formatNumber(reds));
    await page.locator('[data-again]').click();
    await expect(page.locator('.party--setup')).toBeVisible();
  });
});

test.describe('Nameplate', () => {
  const entry = nameplateEntry(daily<NameplateSet>('nameplate'), TODAY, DAILY.from, shown);
  const answer = entry.answer;
  // A wrong guess of the right length that shares letters with the answer: the answer turned around.
  const turned = answer.split('').reverse().join('');
  const miss = turned === answer ? `${answer.slice(1)}${answer[0]}` : turned;
  const tap = async (page: Page, word: string): Promise<void> => {
    for (const letter of word) await page.locator(`.key[data-key="${letter}"]`).click();
  };

  test('marks every letter, opens a clue per miss, and is solved by spelling the surname', async ({ page }) => {
    expect(miss).not.toBe(answer);
    await openAt(page, NOW, './?mode=nameplate');
    await expect(page.locator('.nameplate')).toHaveAttribute('data-letters', String(answer.length));
    await expect(page.locator('.plate__row')).toHaveCount(6);
    await expect(page.locator('.plate__row').first().locator('.plate__tile')).toHaveCount(answer.length);
    await expect(page.locator('.clue')).toHaveCount(0);

    // too short: not a guess
    await tap(page, miss.slice(0, 2));
    await expect(page.locator('.plate__row.is-current .plate__tile--typed')).toHaveCount(2);
    await page.locator('.key[data-key="enter"]').click();
    await expect(page.locator('.plate__status')).toHaveText(`The name has ${answer.length} letters.`);
    await expect(page.locator('.nameplate')).toHaveAttribute('data-guesses', '0');
    await page.locator('.key[data-key="back"]').click();
    await page.locator('.key[data-key="back"]').click();
    await expect(page.locator('.plate__row.is-current .plate__tile--typed')).toHaveCount(0);

    await tap(page, miss);
    // a letter too many is ignored
    await page.locator('.key[data-key="Q"]').click();
    await expect(page.locator('.plate__row.is-current .plate__tile--typed')).toHaveCount(answer.length);
    await page.locator('.key[data-key="enter"]').click();
    await expect(page.locator('.nameplate')).toHaveAttribute('data-guesses', '1');
    const marks = markGuess(answer, miss);
    const tiles = page.locator('.plate__row[data-row="1"] .plate__tile');
    for (let i = 0; i < marks.length; i += 1) await expect(tiles.nth(i)).toHaveAttribute('data-mark', marks[i]!);
    // the keys remember the best mark of each letter
    const game = newNameplate(TODAY, entry);
    guessPlate(game, miss);
    for (const [letter, mark] of keyMarks(game)) await expect(page.locator(`.key[data-key="${letter}"]`)).toHaveClass(new RegExp(`key--${mark}`));
    // one miss, one clue
    await expect(page.locator('.clue.is-open')).toHaveCount(1);
    await expect(page.locator('.clue__q')).toHaveText('Position');

    await page.reload();
    await expect(page.locator('.nameplate')).toHaveAttribute('data-guesses', '1');
    await tap(page, answer);
    await page.locator('.key[data-key="enter"]').click();
    const result = page.locator('.result--nameplate');
    await expect(result).toHaveAttribute('data-solved', 'true');
    await expect(result).toHaveAttribute('data-score', '5');
    await expect(page.locator('.sheet__subject')).toHaveText(entry.name.replace(/'/g, '’'));
    await expect(page.locator('.score')).toHaveText('2 guesses');
    const text = await shareText(page);
    const squares = { place: '🟩', name: '🟨', none: '⬛' } as const;
    expect(text.split('\n')).toEqual(['The Daily Tally: Nameplate', DATE, marks.map((mark) => squares[mark]).join(''), '🟩'.repeat(answer.length), '2/6', `${new URL(page.url()).origin}/${pinned('nameplate')}`]);
    expect(text).not.toContain(answer);
    await page.goto('./');
    await expect(page.locator('.mode[data-mode="nameplate"]')).toContainText('Solved in 2');
  });

  test('six misses end it and name the player', async ({ page }) => {
    await openAt(page, NOW, './?mode=nameplate');
    const letters = 'BCDFGHJKLMNPQRSTVWXZ'.split('').filter((letter) => !answer.includes(letter));
    for (let guess = 0; guess < 6; guess += 1) {
      // six different words made of letters that are not in the name
      const word = Array.from({ length: answer.length }, (_, i) => letters[(guess + i) % letters.length]).join('');
      await tap(page, word);
      await page.locator('.key[data-key="enter"]').click();
    }
    const result = page.locator('.result--nameplate');
    await expect(result).toHaveAttribute('data-solved', 'false');
    await expect(result).toHaveAttribute('data-score', '0');
    await expect(page.locator('.verdict__text')).toHaveText('Not this time');
    await expect(page.locator('.sheet__subject')).toHaveText(entry.name.replace(/'/g, '’'));
    expect((await shareText(page)).split('\n').at(-2)).toBe('X/6');
  });
});

test.describe('Closest Wins', () => {
  const values = new Map(promptsFrom(arcade.questions).map((prompt) => [prompt.key, prompt.subject.value]));

  test('takes secret guesses in turn, gives the round to the nearest, and crowns a winner', async ({ page }) => {
    await openAt(page, NOW, './?mode=closest');
    expect(new URL(page.url()).search).toBe('?mode=closest');
    await expect(page.locator('[data-name]')).toHaveCount(2);
    await page.locator('[data-name="0"]').fill('Ana');
    await page.locator('[data-name="1"]').fill('Bo');
    await page.locator('[data-rounds="3"]').click();
    await expect(page.locator('[data-rounds="3"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-start]').click();

    const asked = new Set<string>();
    /** Enter the round's guesses in the order the table is asked, and return the real total. */
    const playRoundOf = async (round: number, guessFor: (seat: number, value: number) => number): Promise<number> => {
      const screen = page.locator('.party--guess');
      await expect(screen).toHaveAttribute('data-round', String(round));
      const key = (await screen.getAttribute('data-key'))!;
      expect(asked.has(key), 'a total is not asked twice in a sitting').toBe(false);
      asked.add(key);
      const value = values.get(key)!;
      expect(value, key).toBeGreaterThan(0);
      for (let turn = 0; turn < 2; turn += 1) {
        // the first guess moves round the table each round
        const seat = (round - 1 + turn) % 2;
        await expect(page.locator('.party--guess')).toHaveAttribute('data-turn', String(seat));
        await expect(page.locator('[data-guesser]')).toHaveText(seat === 0 ? 'Ana' : 'Bo');
        await expect(page.locator('[data-guess]')).toHaveValue('');
        await expect(page.locator('.lock.is-in')).toHaveCount(turn);
        await page.locator('[data-guess]').fill(formatNumber(guessFor(seat, value)));
        if (turn === 0) await page.locator('[data-lock]').click();
        else await page.locator('[data-guess]').press('Enter');
      }
      await expect(page.locator('.party--reveal')).toHaveAttribute('data-value', String(value));
      return value;
    };

    // round one: Ana is exactly right
    await playRoundOf(1, (seat, value) => (seat === 0 ? value : value + 50));
    await expect(page.locator('.party--reveal')).toHaveAttribute('data-winners', '0');
    await expect(page.locator('.reveal__tag')).toHaveText('Bullseye');
    await expect(page.locator('.guesses__row').first()).toHaveAttribute('data-seat', '0');
    await expect(page.locator('.guesses__row.is-winner .guesses__off')).toHaveText('Exactly right');
    await expect(page.locator('.guesses__row.is-winner .guesses__gain')).toContainText('+2');
    await expect(page.locator('.scores__row[data-seat="0"]')).toHaveAttribute('data-score', '2');
    await expect(page.locator('[data-next]')).toHaveText('Next round');
    await page.locator('[data-next]').click();

    // round two: equally near, above and below. Both score.
    await playRoundOf(2, (seat, value) => (seat === 0 ? value + 5 : value - 5 < 0 ? value + 5 : value - 5));
    await expect(page.locator('.party--reveal')).toHaveAttribute('data-winners', '0,1');
    await expect(page.locator('.guesses__row.is-winner')).toHaveCount(2);
    await expect(page.locator('.scores__row[data-seat="0"]')).toHaveAttribute('data-score', '3');
    await expect(page.locator('.scores__row[data-seat="1"]')).toHaveAttribute('data-score', '1');
    await page.locator('[data-next]').click();

    // round three: Bo is nearer
    await playRoundOf(3, (seat, value) => (seat === 1 ? value + 1 : value + 400));
    await expect(page.locator('.party--reveal')).toHaveAttribute('data-winners', '1');
    await expect(page.locator('.guesses__row').first()).toHaveAttribute('data-seat', '1');
    await expect(page.locator('.guesses__row').first().locator('.guesses__off')).toHaveText('off by 1');
    await expect(page.locator('[data-next]')).toHaveText('See who won');
    await page.locator('[data-next]').click();

    await expect(page.locator('.party--final')).toHaveAttribute('data-champions', '0');
    await expect(page.locator('.party__title')).toHaveText('Ana wins');
    await expect(page.locator('.scores__row')).toHaveCount(2);
    await expect(page.locator('.scores__row').first()).toContainText('Ana');
    // nothing about a party game is saved
    expect(await saved(page)).toBeNull();

    await page.locator('[data-again]').click();
    await expect(page.locator('.party--guess')).toHaveAttribute('data-round', '1');
    await expect(page.locator('[data-guesser]')).toHaveText('Ana');
    expect(asked.has((await page.locator('.party--guess').getAttribute('data-key'))!)).toBe(false);
  });

  test('turns down anything that is not a whole number, and keeps the table when players change', async ({ page }) => {
    await openAt(page, NOW, './?mode=closest');
    await page.locator('[data-more]').click();
    await expect(page.locator('[data-name]')).toHaveCount(3);
    await page.locator('[data-name="2"]').fill('Cy');
    await page.locator('[data-scope="nfl"]').click();
    await page.locator('[data-start]').click();
    await expect(page.locator('.sheet__context')).toContainText('NFL regular season');
    for (const bad of ['', 'lots', '-4', '12.5', '1234567']) {
      await page.locator('[data-guess]').fill(bad);
      await page.locator('[data-lock]').click();
      await expect(page.locator('.turn__error')).toHaveText('Type a whole number, like 27 or 4,100.');
      await expect(page.locator('.lock.is-in')).toHaveCount(0);
    }
    await page.locator('[data-guess]').fill('1 250');
    await page.locator('[data-lock]').click();
    await expect(page.locator('.lock.is-in')).toHaveCount(1);
    await expect(page.locator('[data-guesser]')).toHaveText('Player 2');
    // leaving and coming back finds the same table, mid-round
    await page.locator('.bar .back').tap();
    await page.locator('.mode[data-mode="closest"]').tap();
    await expect(page.locator('.party--guess')).toHaveAttribute('data-turn', '1');
    await expect(page.locator('.lock')).toHaveCount(3);
    await expect(page.locator('.lock').nth(2)).toContainText('Cy');
  });
});

test.describe('the record book', () => {
  test('collects what has been played and shows the streak on the calendar strip', async ({ page }) => {
    await openAt(page, NOW, './?view=records');
    await expect(page.locator('.records')).toHaveAttribute('data-streak', '0');
    await expect(page.locator('.records__empty')).toBeVisible();
    await expect(page.locator('[data-erase]')).toBeDisabled();
    await expect(page.locator('.strip__day')).toHaveCount(14);
    await expect(page.locator('.strip__day.is-today')).toHaveAttribute('data-day', TODAY);

    await page.goto('./?mode=statline');
    await playStatLine(page, 1);
    await page.goto('./');
    await page.locator('.streak-chip').tap();
    await expect(page.locator('.records')).toHaveAttribute('data-streak', '1');
    await expect(page.locator('.score')).toHaveText('1-day streak');
    await expect(page.locator('.strip__day.is-on')).toHaveAttribute('data-day', TODAY);
    await expect(page.locator('.records__empty')).toHaveCount(0);
    await expect(page.locator('.ledger__row')).toHaveCount(1);
    await expect(page.locator('.ledger__row')).toContainText('Stat Line');
    await expect(page.locator('.ledger__row')).toContainText('1 played · 1 solved · best: 2 guesses');
    await expect(page.locator('.records')).toContainText('kept in this browser, on this device only');
  });
});

test.describe('picks', () => {
  test('a league and seasons give their own puzzle, kept and shared under that pick, and remembered for next time', async ({ page }) => {
    await openAt(page, NOW, './?mode=statline');
    const bar = page.locator('.pickbar');
    await expect(bar.locator('[data-pick="league:all"]')).toHaveAttribute('aria-current', 'true');
    await expect(bar.locator('[data-pick="span:all"]')).toHaveAttribute('aria-current', 'true');

    await bar.locator('[data-pick="league:nhl"]').tap();
    expect(new URL(page.url()).search).toBe(pinned('statline', TODAY, 'nhl-all'));
    await page.locator('.pickbar [data-pick="span:5"]').tap();
    expect(new URL(page.url()).search).toBe(pinned('statline', TODAY, 'nhl-5'));
    const narrow = statlineOn(TODAY, 'nhl-5');
    expect(narrow.puzzle.league).toBe('nhl');
    for (const season of narrow.puzzle.seasons) expect(season.season).toBeGreaterThanOrEqual(DAILY.through.nhl - 4);
    await expect(page.locator('.line--lead .line__season')).toContainText(narrow.puzzle.seasons[0]!.seasonLabel);
    await expect(page.locator('.bar__where')).toContainText('Stat Line · NHL · Last 5');

    await playStatLine(page, 0, 'nhl-5');
    const lines = (await shareText(page)).split('\n');
    expect(lines[0]).toBe('The Daily Tally: Stat Line (NHL · Last 5)');
    expect(lines.at(-1)).toBe(`${new URL(page.url()).origin}/${pinned('statline', TODAY, 'nhl-5')}`);
    const record = await saved(page);
    expect(Object.keys(record!.days[TODAY]!.done!)).toEqual(['statline@nhl-5']);
    expect(record!.active).toEqual([TODAY]);

    // back on the lineup the card opens with the same pick and shows its result
    await page.goto('./');
    const card = page.locator('.mode[data-mode="statline"]');
    await expect(card).toContainText('NHL · Last 5: Solved in 1');
    await expect(card).toHaveClass(/is-done/);
    await expect(page.locator('.daybar')).toHaveText('Today’s card: 1 of 3 played');
    await card.tap();
    await expect(page.locator('.result--statline')).toBeVisible();

    // another pick of the same game is a fresh puzzle
    await page.locator('.pickbar [data-pick="league:nba"]').tap();
    await expect(page.locator('.statline')).toBeVisible();

    // a shared link opens exactly that pick, even where another was remembered
    await page.goto(`./${pinned('rare', TODAY, 'nfl-all')}`);
    await expect(page.locator('.pickbar [data-pick="league:nfl"]')).toHaveAttribute('aria-current', 'true');
    await page.locator('[data-begin]').click();
    await expect(page.locator('.sheet__ask')).toHaveText(rareOn(TODAY, 'nfl-all').prompts[0]!.text);

    await page.goto('./?view=records');
    await expect(page.locator('.ledger__row')).toContainText(['Stat Line · NHL · Last 5']);
  });

  test('a link with a league or span that does not exist says so', async ({ page }) => {
    await openAt(page, NOW, './?mode=statline&league=nhl&span=3');
    await expect(page.locator('.notice')).toContainText('“3” is not a span of seasons');
  });
});
