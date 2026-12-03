import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { bestLine, bustPuzzle } from '../../src/modes/bust';
import { promptsFrom } from '../../src/modes/closest';
import { cutsBoards } from '../../src/modes/cuts';
import { dayShown } from '../../src/modes/daily';
import { factsShown } from '../../src/modes/deck';
import { keyMarks, markGuess, nameplateEntry, newNameplate, guessPlate } from '../../src/modes/nameplate';
import { rankAnswer, rankPuzzle } from '../../src/modes/rank';
import { squadPuzzle } from '../../src/modes/squads';
import { LEAGUE_INFO, ROUNDS } from '../../src/shared/catalog';
import { formatDayShort } from '../../src/shared/dates';
import type { ArcadePool } from '../../src/shared/extras';
import { formatNumber } from '../../src/shared/format';
import { onBoard, type BustSet, type CutsSet, type NameplateSet, type RankSet, type SquadSet } from '../../src/shared/games';
import type { DailyIndex } from '../../src/shared/picks';
import { PACKS, PACK_SETS, packById, packForDay, packSets, specialQuestions } from '../../src/shared/packs';
import { ALL_RIGHT, ALL_WRONG, MIXED_PICKS, NOW, ROUND_SIZE, TODAY, index, openAt, playRound, questionsOf, saved, tab } from './helpers';

/**
 * The daily games, the special, the packs, Closest Wins and the record book.
 * What each screen should show is worked out from the published files with
 * the same rules the site uses.
 */
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const VERSION = index.extras![0]!;
const extras = <T>(name: string): T => JSON.parse(readFileSync(join(DIST, 'data', 'extras', VERSION.id, `${name}.json`), 'utf8')) as T;
const arcade = extras<ArcadePool>('arcade');
/** The daily games read their own lists, one per pick. A game opened with no pick in its link gets all leagues and every season. */
const DAILY = (JSON.parse(readFileSync(join(DIST, 'data', 'daily', 'index.json'), 'utf8')) as DailyIndex).versions[0]!;
const daily = <T>(game: string, key = 'all-all'): T => JSON.parse(readFileSync(join(DIST, 'data', 'daily', DAILY.id, game, `${key}.json`), 'utf8')) as T;
const shown = dayShown(null);
/** The address a daily game settles on: its pick and its day. */
const pinned = (mode: string, day = TODAY, key = 'all-all'): string => `?mode=${mode}&league=${key.split('-')[0]}&span=${key.split('-')[1]}&day=${day}`;
const rounds = ROUNDS.flatMap((round) => questionsOf(TODAY, round));
const DATE = formatDayShort(TODAY);

/** The text a result would share. It is in the page, behind the copy button. */
const shareText = (page: Page): Promise<string> => page.locator('.share__text').inputValue();
const attr = (name: string): string => `[data-tile=${JSON.stringify(name)}]`;

test.describe('the daily shelf', () => {
  test('offers the special and the five games, each fixed to its date', async ({ page }) => {
    await openAt(page, NOW);
    const cards = page.locator('.modes--daily a.mode');
    await expect(cards).toHaveCount(6);
    await expect(cards.locator('.mode__name')).toHaveText([packForDay(TODAY).name, 'Deep Cuts', 'Squads', 'Blind Rank', 'Bust', 'Nameplate']);
    await expect(page.locator('.daybar')).toHaveText('Today’s card: 6 to play');
    await expect(page.locator('.streak-chip')).toHaveText('Start a streak: finish any game today');
    for (const mode of ['cuts', 'squads', 'rank', 'bust', 'nameplate', 'special']) {
      await page.goto(`./?mode=${mode}`);
      await expect(page.locator(`[data-mode="${mode}"]`).first()).toBeVisible();
      expect(new URL(page.url()).search, mode).toBe(mode === 'special' ? `?mode=special&day=${TODAY}` : pinned(mode));
    }
  });

  test('an earlier day keeps its own games, and a day that has not come says when it opens', async ({ page }) => {
    const earlier = index.days[index.days.indexOf(TODAY) - 1]!;
    const tomorrow = index.days[index.days.indexOf(TODAY) + 1]!;
    await openAt(page, NOW, `./?day=${earlier}`);
    await expect(page.locator('h2.shelf')).toHaveText([`Games for ${formatDayShort(earlier)}`]);
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(6);
    await expect(page.locator('.mode[data-mode="special"]')).toContainText(packForDay(earlier).name);
    await page.locator('.mode[data-mode="rank"]').tap();
    await expect(page.locator('.rank')).toHaveAttribute('data-day', earlier);
    expect(new URL(page.url()).search).toBe(pinned('rank', earlier));
    const theirs = rankPuzzle(daily<RankSet>('rank'), earlier, DAILY.from, shown);
    await expect(page.locator('.dealt__name')).toHaveText(theirs.cards[0]!.name.replace(/'/g, '’'));

    await page.goto(`./?mode=squads&day=${tomorrow}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`This Squads opens ${formatDayShort(tomorrow)}`);
    await page.goto(`./?mode=special&day=${tomorrow}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`This special opens ${formatDayShort(tomorrow)}`);
  });
});

test.describe('tabs', () => {
  test('the lineup comes back on the tab the last game was opened from', async ({ page }) => {
    await openAt(page, NOW);
    await tab(page, 'party');
    await page.locator('.mode[data-mode="closest"]').tap();
    await expect(page.locator('.party--setup')).toBeVisible();
    await page.locator('.bar .back').tap();
    await expect(page.locator('[data-tab="party"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.mode[data-mode="imposter"]')).toBeVisible();
    // a link straight to a game counts too
    await page.goto('./?mode=blitz');
    await expect(page.locator('.blitz')).toBeVisible();
    await page.locator('.bar .back').tap();
    await expect(page.locator('[data-tab="arcade"]')).toHaveAttribute('aria-selected', 'true');
    await page.goto('./?mode=rank');
    await page.locator('.bar .back').tap();
    await expect(page.locator('[data-tab="daily"]')).toHaveAttribute('aria-selected', 'true');
    // an earlier day has only its own games: no tabs, and no rounds
    await page.goto(`./?day=${index.days[index.days.indexOf(TODAY) - 1]}`);
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(6);
    await expect(page.locator('.tile')).toHaveCount(0);
    await expect(page.locator('.tabs')).toHaveCount(0);
  });
});

test.describe('Deep Cuts', () => {
  const cuts = daily<CutsSet>('cuts');
  const boards = cutsBoards(cuts, TODAY, DAILY.from, shown);

  test('pays for the depth of the answer, shows the whole board, and keeps the result', async ({ page }) => {
    await openAt(page, NOW, './?mode=cuts');
    // board one: the last name on the board, worth the most
    const first = boards[0]!;
    const rows = onBoard(first);
    const deep = rows.at(-1)!;
    await expect(page.locator('.sheet__ask')).toContainText('in the top 10 for');
    await expect(page.locator('.board')).toHaveCount(0);
    await page.locator('[data-guess]').fill(cuts.names[first.league][deep.name]!);
    await page.locator(`[data-suggest="${deep.name}"]`).click();
    await expect(page.locator('.cuts')).toHaveAttribute('data-revealed', 'true');
    await expect(page.locator('.verdict__text')).toHaveText('On the board');
    await expect(page.locator('.verdict__plus')).toHaveText(`+${deep.points}`);
    expect(deep.points).toBe(100);
    await expect(page.locator('.board__row')).toHaveCount(rows.length);
    await expect(page.locator('.board__row.is-picked .board__value')).toContainText(formatNumber(deep.value));
    await expect(page.locator('.board__row').first().locator('.board__points')).toContainText('10');
    await page.locator('[data-next]').click();

    // board two: no answer
    await expect(page.locator('.cuts')).toHaveAttribute('data-board', '2');
    await page.locator('[data-pass]').click();
    await expect(page.locator('.verdict__text')).toHaveText('Not on the board');
    await expect(page.locator('.reveal__line').first()).toHaveText('No answer on this one.');
    await page.locator('[data-next]').click();

    // board three: one of the leaders, but below the board
    const third = boards[2]!;
    const onIt = new Set(onBoard(third).map((row) => row.name));
    const below = third.rows.find((row) => !onIt.has(row[0]))!;
    await page.locator('[data-guess]').fill(cuts.names[third.league][below[0]]!);
    await page.locator(`[data-suggest="${below[0]}"]`).click();
    await expect(page.locator('.verdict__text')).toHaveText('Not on the board');
    await expect(page.locator('.reveal__line').first()).toContainText(formatNumber(below[1]));
    await expect(page.locator('[data-next]')).toHaveText('See your score');
    await page.locator('[data-next]').click();

    const result = page.locator('.result--cuts');
    await expect(result).toHaveAttribute('data-score', '100');
    await expect(page.locator('.score')).toHaveText('100 points');
    await expect(page.locator('.recap__row')).toHaveCount(3);
    expect((await shareText(page)).split('\n')).toEqual([
      'The Daily Tally: Deep Cuts',
      DATE,
      `⛏️ ${LEAGUE_INFO[first.league].name} #${deep.place} · ${LEAGUE_INFO[boards[1]!.league].name} ✖️ · ${LEAGUE_INFO[third.league].name} ✖️ · 100 points`,
      `${new URL(page.url()).origin}/${pinned('cuts')}`,
    ]);
    // nobody's name is in what gets shared
    expect(await shareText(page)).not.toContain(cuts.names[first.league][deep.name]!);

    await page.reload();
    await expect(page.locator('.result--cuts')).toHaveAttribute('data-score', '100');
    await page.locator('.bar .back').tap();
    await expect(page.locator('.mode[data-mode="cuts"]')).toContainText('100 points');
    await expect(page.locator('.mode[data-mode="cuts"]')).toHaveClass(/is-done/);
    await expect(page.locator('.daybar')).toHaveText('Today’s card: 1 of 6 played');
    await expect(page.locator('.streak-chip')).toHaveText('1-day streak');
  });

  test('a board left half answered carries on after a reload, with the answer still locked in', async ({ page }) => {
    await openAt(page, NOW, './?mode=cuts');
    const leader = onBoard(boards[0]!)[0]!;
    await page.locator('[data-guess]').fill(cuts.names[boards[0]!.league][leader.name]!);
    await page.locator(`[data-suggest="${leader.name}"]`).click();
    await expect(page.locator('.verdict__plus')).toHaveText(`+${leader.points}`);
    await page.reload();
    await expect(page.locator('.cuts')).toHaveAttribute('data-revealed', 'true');
    await expect(page.locator('.cuts')).toHaveAttribute('data-board', '1');
    await expect(page.locator('[data-guess]')).toHaveCount(0);
    await page.goto('./');
    await expect(page.locator('.mode[data-mode="cuts"]')).toContainText('Continue');
  });

  test('nothing is answered by typing alone, and a name that is not in the game says so', async ({ page }) => {
    await openAt(page, NOW, './?mode=cuts');
    await page.locator('[data-guess]').fill('zzzz');
    await expect(page.locator('.suggest')).toHaveClass(/is-empty/);
    await expect(page.locator('.guess__none')).toBeVisible();
    await expect(page.locator('.cuts')).toHaveAttribute('data-revealed', 'false');
  });
});

test.describe('Squads', () => {
  const puzzle = squadPuzzle(daily<SquadSet>('squads'), TODAY, DAILY.from, shown);
  const [one, two] = puzzle.groups;

  test('finds four groups, charges a mistake once, and shares only colored squares', async ({ page }) => {
    await openAt(page, NOW, './?mode=squads');
    await expect(page.locator('.grid__tile')).toHaveCount(16);
    await expect(page.locator('[data-submit]')).toBeDisabled();
    // three from one group and one from another
    for (const name of [...one!.members.slice(0, 3), two!.members[0]!]) await page.locator(attr(name)).click();
    await expect(page.locator('.grid__tile.is-picked')).toHaveCount(4);
    await expect(page.locator('.squads__status')).toHaveText('4 of 4 picked');
    // a fifth cannot be picked
    await page.locator(attr(two!.members[1]!)).click();
    await expect(page.locator('.grid__tile.is-picked')).toHaveCount(4);
    await page.locator('[data-submit]').click();
    await expect(page.locator('.squads__status')).toHaveText('One away. 3 mistakes left.');
    await expect(page.locator('.squads')).toHaveAttribute('data-mistakes', '1');
    await expect(page.locator('.pip.is-spent')).toHaveCount(1);
    // the same four again cost nothing
    await page.locator('[data-submit]').click();
    await expect(page.locator('.squads__status')).toHaveText('You already tried those four.');
    await expect(page.locator('.squads')).toHaveAttribute('data-mistakes', '1');
    await page.locator('[data-clear]').click();
    await expect(page.locator('.grid__tile.is-picked')).toHaveCount(0);

    for (const [i, group] of puzzle.groups.entries()) {
      for (const name of group.members) await page.locator(attr(name)).click();
      await page.locator('[data-submit]').click();
      if (i < puzzle.groups.length - 1) {
        await expect(page.locator('.squads')).toHaveAttribute('data-solved', String(i + 1));
        await expect(page.locator('.grid__tile')).toHaveCount(16 - 4 * (i + 1));
        await expect(page.locator(`.squad[data-group="${i}"] .squad__label`)).toContainText(group.label);
      }
    }
    const result = page.locator('.result--squads');
    await expect(result).toHaveAttribute('data-over', 'true');
    await expect(page.locator('.verdict__text')).toHaveText('Solved');
    await expect(page.locator('.score')).toHaveText('1 mistake');
    await expect(page.locator('.squad')).toHaveCount(4);
    await expect(page.locator('.squad.is-missed')).toHaveCount(0);
    const text = await shareText(page);
    expect(text.split('\n')).toEqual(['The Daily Tally: Squads', DATE, '🟦🟦🟦🟩', '🟦🟦🟦🟦', '🟩🟩🟩🟩', '🟧🟧🟧🟧', '🟪🟪🟪🟪', 'Solved with 1 mistake', `${new URL(page.url()).origin}/${pinned('squads')}`]);
    for (const group of puzzle.groups) expect(text).not.toContain(group.label);

    await page.reload();
    await expect(page.locator('.result--squads .score')).toHaveText('1 mistake');
    await page.locator('.bar .back').tap();
    await expect(page.locator('.mode[data-mode="squads"]')).toContainText('Solved');
  });

  test('four mistakes end the grid and show every group', async ({ page }) => {
    await openAt(page, NOW, './?mode=squads');
    for (let miss = 0; miss < 4; miss += 1) {
      await page.locator('[data-clear]').click({ force: true });
      for (const name of [...one!.members.slice(0, 3), two!.members[miss]!]) await page.locator(attr(name)).click();
      await page.locator('[data-submit]').click();
    }
    await expect(page.locator('.result--squads')).toHaveAttribute('data-mistakes', '4');
    await expect(page.locator('.verdict__text')).toHaveText('Out of guesses');
    await expect(page.locator('.score')).toHaveText('0 of 4 groups');
    await expect(page.locator('.squad.is-missed')).toHaveCount(4);
    await expect(page.locator('.grid__tile')).toHaveCount(0);
    expect(await shareText(page)).toContain('0 of 4 groups');
    // the mistakes are remembered, so a reload is not a way to start over
    await page.reload();
    await expect(page.locator('.result--squads')).toHaveAttribute('data-mistakes', '4');
  });
});

test.describe('Blind Rank', () => {
  const puzzle = rankPuzzle(daily<RankSet>('rank'), TODAY, DAILY.from, shown);
  const answer = rankAnswer(puzzle);

  test('deals one card at a time, hides every total until the end, and scores the slots', async ({ page }) => {
    await openAt(page, NOW, './?mode=rank');
    for (let card = 0; card < puzzle.cards.length; card += 1) {
      await expect(page.locator('.rank')).toHaveAttribute('data-placed', String(card));
      await expect(page.locator('.dealt__name')).toHaveText(puzzle.cards[card]!.name.replace(/'/g, '’'));
      await expect(page.locator('.slot__value')).toHaveCount(0);
      await expect(page.locator('.slot--filled')).toHaveCount(card);
      // every card goes where its total belongs
      await page.locator(`.slot--open[data-slot="${answer.indexOf(card) + 1}"]`).click();
    }
    const result = page.locator('.result--rank');
    await expect(result).toHaveAttribute('data-score', '5');
    await expect(page.locator('.score')).toHaveText('You got 5 of 5');
    await expect(page.locator('.slot.is-hit')).toHaveCount(5);
    await expect(page.locator('.slot__value .count')).toHaveText(answer.map((card) => formatNumber(puzzle.cards[card]!.value)));
    await expect(page.locator('.truth')).toHaveCount(0);
    await expect(page.locator('.tier')).toContainText('Hall of Famer');
    expect((await shareText(page)).split('\n')[2]).toBe('🟩🟩🟩🟩🟩 5/5');
  });

  test('a card stays where it was put, and the right order is shown after a miss', async ({ page }) => {
    await openAt(page, NOW, './?mode=rank');
    // first card into first place, and so on down: the order they were dealt in
    for (let card = 0; card < puzzle.cards.length; card += 1) {
      await page.locator(`.slot--open[data-slot="${card + 1}"]`).click();
      if (card === 1) {
        await page.reload();
        await expect(page.locator('.rank')).toHaveAttribute('data-placed', '2');
        await expect(page.locator('.slot--filled')).toHaveCount(2);
      }
    }
    const expected = answer.filter((card, slot) => card === slot).length;
    await expect(page.locator('.result--rank')).toHaveAttribute('data-score', String(expected));
    expect(expected).toBeLessThan(5);
    await expect(page.locator('.truth__list li')).toHaveCount(5);
    await expect(page.locator('.truth__value')).toHaveText(answer.map((card) => formatNumber(puzzle.cards[card]!.value)));
    await page.goto('./');
    await expect(page.locator('.mode[data-mode="rank"]')).toContainText(`${expected} of 5`);
  });
});

test.describe('Bust', () => {
  const puzzle = bustPuzzle(daily<BustSet>('bust'), TODAY, DAILY.from, shown);
  const line = bestLine(puzzle);

  test('a perfect line lands right on the number', async ({ page }) => {
    await openAt(page, NOW, './?mode=bust');
    await expect(page.locator('.sheet__ask')).toHaveText(`Reach ${formatNumber(puzzle.target)} without going over`);
    // it plays like blackjack: a face-down number, hit, pass or stand
    await expect(page.locator('[data-take]')).toHaveText('Hit');
    await expect(page.locator('[data-stop]')).toHaveText('Stand on 0');
    await expect(page.locator('.dealt__hidden')).toContainText('?');
    await expect(page.locator('.meter__goal')).toHaveText(formatNumber(puzzle.target));
    let total = 0;
    for (let at = 0; at <= line.at(-1)!; at += 1) {
      await expect(page.locator('.bust')).toHaveAttribute('data-card', String(at + 1));
      await expect(page.locator('.dealt__name')).toHaveText(puzzle.cards[at]!.name.replace(/'/g, '’'));
      if (line.includes(at)) {
        total += puzzle.cards[at]!.value;
        await page.locator('[data-take]').click();
        if (total < puzzle.target) await expect(page.locator('.meter')).toHaveAttribute('data-total', String(total));
      } else {
        await page.locator('[data-pass]').click();
      }
      // a card's number shows only once it has been dealt with
      await expect(page.locator('.log__row').last()).toContainText(formatNumber(puzzle.cards[at]!.value));
    }
    expect(total).toBe(puzzle.target);
    await page.locator('[data-stop]').click();
    const result = page.locator('.result--bust');
    await expect(result).toHaveAttribute('data-score', String(puzzle.target));
    await expect(result).toHaveAttribute('data-bust', 'false');
    await expect(page.locator('.verdict__text')).toHaveText('Blackjack');
    await expect(page.locator('.tier')).toContainText('Hall of Famer');
    await expect(page.locator('.bust__best')).toHaveCount(0);
    expect((await shareText(page)).split('\n')[2]).toBe(`🎯 ${formatNumber(total)} of ${formatNumber(puzzle.target)} with ${line.length} cards`);
  });

  test('going over scores nothing, and the passes run out', async ({ page }) => {
    await openAt(page, NOW, './?mode=bust');
    await expect(page.locator('[data-pass]')).toHaveText('Pass (3 left)');
    await page.locator('[data-pass]').click();
    await expect(page.locator('[data-pass]')).toHaveText('Pass (2 left)');
    await page.reload();
    await expect(page.locator('.bust')).toHaveAttribute('data-card', '2');
    await expect(page.locator('[data-pass]')).toHaveText('Pass (2 left)');
    // take everything that comes
    let total = 0;
    for (let at = 1; at < puzzle.cards.length && total <= puzzle.target; at += 1) {
      total += puzzle.cards[at]!.value;
      await page.locator('[data-take]').click();
    }
    expect(total).toBeGreaterThan(puzzle.target);
    const result = page.locator('.result--bust');
    await expect(result).toHaveAttribute('data-bust', 'true');
    await expect(result).toHaveAttribute('data-score', '0');
    await expect(page.locator('.verdict__text')).toHaveText('Bust');
    await expect(page.locator('.score__line')).toContainText('A bust scores nothing.');
    await expect(page.locator('.bust__best')).toContainText(`= ${formatNumber(puzzle.target)}.`);
    expect((await shareText(page)).split('\n')[2]).toBe(`💥 Bust at ${formatNumber(total)} of ${formatNumber(puzzle.target)}`);
    await page.goto('./');
    await expect(page.locator('.mode[data-mode="bust"]')).toContainText('Bust');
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

test.describe('the day’s special', () => {
  const special = specialQuestions(arcade.questions, arcade.id, TODAY, factsShown(rounds));

  test('is five themed questions from the published pool, saved and shared like a round', async ({ page }) => {
    expect(special.questions).toHaveLength(ROUND_SIZE);
    await openAt(page, NOW);
    const card = page.locator('.mode[data-mode="special"]');
    await expect(card).toContainText(special.pack.name);
    await expect(card).toContainText('Today’s special');
    await card.tap();
    await expect(page.locator('.round--quiz')).toHaveAttribute('data-pack', special.pack.id);
    await expect(page.locator('.sheet[data-qid]')).toHaveAttribute('data-qid', special.questions[0]!.id);
    await playRound(page, special.questions, MIXED_PICKS);
    const result = page.locator('.result--quiz');
    await expect(result).toHaveAttribute('data-score', '3');
    await expect(page.locator('.sheet__context').first()).toHaveText(`${special.pack.name}, today’s special`);
    await expect(page.locator('[data-news="streak"]')).toHaveText('Streak started: day 1');
    expect((await shareText(page)).split('\n')).toEqual([`The Daily Tally: ${special.pack.name} special`, DATE, '🟩⬛🟩🟩⬛ 3/5', `${new URL(page.url()).origin}/?mode=special&day=${TODAY}`]);
    expect((await saved(page))!.days[TODAY]!.done!.special).toEqual({ score: 3, max: 5, on: TODAY });

    await page.reload();
    await expect(page.locator('.result--quiz')).toHaveAttribute('data-score', '3');
    // the result points at the pack the questions came from
    await page.locator('[data-pack-link]').click();
    await expect(page.locator('.pack-page')).toHaveAttribute('data-pack', special.pack.id);
    await page.goto('./');
    await expect(page.locator('.mode[data-mode="special"]')).toContainText('3 of 5');
    await expect(page.locator('.mode[data-mode="special"]')).toHaveClass(/is-done/);
  });

  test('a special left half played carries on after a reload', async ({ page }) => {
    await openAt(page, NOW, './?mode=special');
    await page.locator('.choice[data-choice="0"]').click();
    await expect(page.locator('.reveal')).toBeVisible();
    await page.reload();
    await expect(page.locator('.round--quiz')).toHaveAttribute('data-question', '2');
    await expect(page.locator('.sheet[data-qid]')).toHaveAttribute('data-qid', special.questions[1]!.id);
    await page.goto('./');
    await expect(page.locator('.mode[data-mode="special"]')).toContainText('Continue');
  });
});

test.describe('packs', () => {
  test('lists the seven themes, marks today’s, and plays a set at a time', async ({ page }) => {
    await openAt(page, NOW);
    await tab(page, 'arcade');
    await page.locator('.mode[data-mode="pack"]').tap();
    expect(new URL(page.url()).search).toBe('?view=packs');
    await expect(page.locator('.packcard')).toHaveCount(PACKS.length);
    await expect(page.locator('.packcard__name')).toHaveText(PACKS.map((pack) => pack.name));
    await expect(page.locator('.packcard__day.is-today')).toHaveCount(1);
    await expect(page.locator(`.packcard[data-pack="${packForDay(TODAY).id}"] .packcard__day`)).toHaveText('Today’s theme');

    const pack = packById('gunslingers')!;
    const sets = packSets(arcade.questions, arcade.id, pack);
    await page.locator('.packcard[data-pack="gunslingers"]').tap();
    await expect(page.locator('.pack-page')).toHaveAttribute('data-played', '0');
    await expect(page.locator('.setrow')).toHaveCount(PACK_SETS);
    await page.locator('.setrow[data-set="2"]').tap();
    expect(new URL(page.url()).search).toBe('?mode=pack&pack=gunslingers&set=2');
    await expect(page.locator('.sheet[data-qid]')).toHaveAttribute('data-qid', sets[1]![0]!.id);
    await playRound(page, sets[1]!, ALL_RIGHT);
    await expect(page.locator('.result--quiz')).toHaveAttribute('data-score', '5');
    await expect(page.locator('.sheet__context').first()).toHaveText('Gunslingers, set 2 of 6');
    expect((await shareText(page)).split('\n')).toEqual(['The Daily Tally: Gunslingers, set 2', '🟩🟩🟩🟩🟩 5/5', `${new URL(page.url()).origin}/?mode=pack&pack=gunslingers&set=2`]);
    await expect(page.locator('[data-next-set]')).toHaveText('Play set 3');

    // playing it again never lowers the best
    await page.locator('[data-again]').click();
    await playRound(page, sets[1]!, ALL_WRONG);
    await expect(page.locator('.result--quiz')).toHaveAttribute('data-score', '0');
    await expect(page.locator('.news')).toHaveCount(0);
    await page.locator('.bar .back').tap();
    await expect(page.locator('.pack-page')).toHaveAttribute('data-played', '1');
    await expect(page.locator('.setrow[data-set="2"]')).toHaveAttribute('data-best', '5');
    await expect(page.locator('.setrow[data-set="2"]')).toContainText('Best: 5 of 5');
    await expect(page.locator('.setrow[data-set="1"]')).toContainText('Play');

    // packs are kept, but are not part of the day: no streak
    await page.reload();
    await expect(page.locator('.setrow[data-set="2"]')).toHaveAttribute('data-best', '5');
    await page.goto('./');
    await expect(page.locator('.mode[data-mode="pack"]')).toContainText('1 of 42 sets');
    await expect(page.locator('.streak-chip')).toHaveAttribute('data-streak', '0');
    await page.goto('./?view=records');
    await expect(page.locator('.ledger__row').filter({ hasText: 'Packs' })).toContainText('1 of 42 sets played · 1 perfect');
  });

  test('a link to a pack or a set that does not exist lands somewhere sensible', async ({ page }) => {
    await openAt(page, NOW, './?mode=pack&pack=no-such-pack');
    await expect(page.locator('.packs-page')).toBeVisible();
    expect(new URL(page.url()).search).toBe('?view=packs');
    await page.goto('./?mode=pack');
    await expect(page.locator('.packs-page')).toBeVisible();
    await page.goto('./?mode=pack&pack=throwback&set=40');
    await expect(page.locator('.pack-page')).toHaveAttribute('data-pack', 'throwback');
    expect(new URL(page.url()).search).toBe('?mode=pack&pack=throwback');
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

    await page.goto('./?mode=rank');
    for (let slot = 1; slot <= 5; slot += 1) await page.locator(`.slot--open[data-slot="${slot}"]`).click();
    await expect(page.locator('.result--rank')).toBeVisible();
    await page.goto('./');
    await page.locator('.streak-chip').tap();
    await expect(page.locator('.records')).toHaveAttribute('data-streak', '1');
    await expect(page.locator('.score')).toHaveText('1-day streak');
    await expect(page.locator('.strip__day.is-on')).toHaveAttribute('data-day', TODAY);
    await expect(page.locator('.records__empty')).toHaveCount(0);
    await expect(page.locator('.ledger__row')).toHaveCount(1);
    await expect(page.locator('.ledger__row')).toContainText('Blind Rank');
    await expect(page.locator('.ledger__row')).toContainText('1 played');
    await expect(page.locator('.records')).toContainText('kept in this browser, on this device only');
  });
});

test.describe('picks', () => {
  test('a league and seasons give their own puzzle, kept and shared under that pick, and remembered for next time', async ({ page }) => {
    await openAt(page, NOW, './?mode=rank');
    const bar = page.locator('.pickbar');
    await expect(bar.locator('[data-pick="league:all"]')).toHaveAttribute('aria-current', 'true');
    await expect(bar.locator('[data-pick="span:all"]')).toHaveAttribute('aria-current', 'true');
    const wide = rankPuzzle(daily<RankSet>('rank'), TODAY, DAILY.from, shown);
    await expect(page.locator('.dealt__name')).toHaveText(wide.cards[0]!.name.replace(/'/g, '’'));

    // NHL, then the last five seasons: each tap is a new puzzle, from that pick's own list
    await bar.locator('[data-pick="league:nhl"]').tap();
    await expect(page.locator('.pickbar [data-pick="league:nhl"]')).toHaveAttribute('aria-current', 'true');
    expect(new URL(page.url()).search).toBe(pinned('rank', TODAY, 'nhl-all'));
    await page.locator('.pickbar [data-pick="span:5"]').tap();
    expect(new URL(page.url()).search).toBe(pinned('rank', TODAY, 'nhl-5'));
    const narrow = rankPuzzle(daily<RankSet>('rank', 'nhl-5'), TODAY, DAILY.from, shown);
    expect(narrow.league).toBe('nhl');
    for (const card of narrow.cards) expect(card.season).toBeGreaterThanOrEqual(DAILY.through.nhl - 4);
    await expect(page.locator('.dealt__name')).toHaveText(narrow.cards[0]!.name.replace(/'/g, '’'));
    await expect(page.locator('.bar__where')).toContainText('Blind Rank · NHL · Last 5');

    for (let slot = 1; slot <= 5; slot += 1) await page.locator(`.slot--open[data-slot="${slot}"]`).click();
    await expect(page.locator('.result--rank')).toBeVisible();
    const lines = (await shareText(page)).split('\n');
    expect(lines[0]).toBe('The Daily Tally: Blind Rank (NHL · Last 5)');
    expect(lines.at(-1)).toBe(`${new URL(page.url()).origin}/${pinned('rank', TODAY, 'nhl-5')}`);

    // the result is kept under the pick, and the day counts towards the streak
    const record = await saved(page);
    expect(Object.keys(record!.days[TODAY]!.done!)).toEqual(['rank@nhl-5']);
    expect(record!.active).toEqual([TODAY]);

    // back on the lineup the card opens with the same pick and shows its result
    await page.goto('./');
    const card = page.locator('.mode[data-mode="rank"]');
    await expect(card).toContainText('NHL · Last 5:');
    await expect(card).toHaveClass(/is-done/);
    await expect(page.locator('.daybar')).toHaveText('Today’s card: 1 of 6 played');
    await card.tap();
    await expect(page.locator('.result--rank')).toBeVisible();
    expect(new URL(page.url()).search).toBe(pinned('rank', TODAY, 'nhl-5'));

    // another pick of the same game is a fresh puzzle, played separately
    await page.locator('.pickbar [data-pick="league:nba"]').tap();
    await expect(page.locator('.rank')).toBeVisible();
    await expect(page.locator('.result--rank')).toHaveCount(0);

    // a shared link opens exactly that pick, even where another was remembered
    await page.goto(`./${pinned('squads', TODAY, 'nfl-10')}`);
    await expect(page.locator('.pickbar [data-pick="league:nfl"]')).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.pickbar [data-pick="span:10"]')).toHaveAttribute('aria-current', 'true');
    const grid = squadPuzzle(daily<SquadSet>('squads', 'nfl-10'), TODAY, DAILY.from, shown);
    expect(grid.scope).toBe('nfl');
    const names = grid.groups.flatMap((group) => group.members).map((name) => name.replace(/'/g, '’')).sort();
    expect((await page.locator('.grid__tile').allTextContents()).map((text) => text.trim()).sort()).toEqual(names);

    // the record book names the pick
    await page.goto('./?view=records');
    await expect(page.locator('.ledger__row')).toContainText(['Blind Rank · NHL · Last 5']);
  });

  test('Deep Cuts with one league shows one board per stat, all from that league', async ({ page }) => {
    await openAt(page, NOW, `./${pinned('cuts', TODAY, 'nba-10')}`);
    const set = daily<CutsSet>('cuts', 'nba-10');
    const boards = cutsBoards(set, TODAY, DAILY.from, shown);
    expect(new Set(boards.map((board) => board.league))).toEqual(new Set(['nba']));
    expect(new Set(boards.map((board) => board.stat)).size).toBe(3);
    await expect(page.locator('.hud__count')).toContainText('Board 1 of 3');
    await expect(page.locator('.sheet--cuts')).toHaveAttribute('data-surface', 'nba');
  });

  test('a link with a league or span that does not exist says so', async ({ page }) => {
    await openAt(page, NOW, './?mode=bust&league=nhl&span=3');
    await expect(page.locator('.notice')).toContainText('“3” is not a span of seasons');
  });
});
