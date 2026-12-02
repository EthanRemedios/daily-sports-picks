import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { HIT_PAUSE_MS, MISS_PAUSE_MS } from '../../src/modes/blitz';
import { HOLD_MS } from '../../src/modes/imposter';
import { CLUES, START_POINTS, WRONG_GUESS_COST, clueText, dailyMystery } from '../../src/modes/mystery';
import { formatDayShort } from '../../src/shared/dates';
import { choiceCount, correctChoice } from '../../src/shared/evaluate';
import type { ArcadePool, MysterySet, PartySet } from '../../src/shared/extras';
import { factKeysOf, subjectsOf } from '../../src/shared/keys';
import { ROUNDS } from '../../src/shared/catalog';
import type { Question } from '../../src/shared/types';
import { NOW, TODAY, index, next, openAt, questionsOf, saved, tab } from './helpers';

/** The arcade: Sudden Death, Blitz, Mystery Player and Imposter. Expected values come from the published files. */
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const VERSION = index.extras![0]!;
const extras = <T>(name: string): T => JSON.parse(readFileSync(join(DIST, 'data', 'extras', VERSION.id, `${name}.json`), 'utf8')) as T;
const arcade = extras<ArcadePool>('arcade');
const mystery = extras<MysterySet>('mystery');
const party = extras<PartySet>('party');
const byId = new Map(arcade.questions.map((question) => [question.id, question]));

/** The question on screen, looked up in the published pool. */
async function onScreen(page: Page): Promise<Question> {
  const id = await page.locator('.sheet[data-qid]').getAttribute('data-qid');
  const question = byId.get(id ?? '');
  expect(question, `question ${id} is in the published arcade pool`).toBeTruthy();
  return question as Question;
}
const right = (question: Question): number => correctChoice(question);
const wrong = (question: Question): number => (correctChoice(question) + 1) % choiceCount(question);
const pick = (page: Page, choice: number) => page.locator(`.choice[data-choice="${choice}"]`).click();

test.describe('arcade shelf', () => {
  test('the lineup offers the arcade and party shelves, and their data is fetched only when a game is opened', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await openAt(page, NOW);
    // three tabs: the daily card first, with its progress
    await expect(page.locator('.tabs .tab__name')).toHaveText(['Daily', 'Arcade', 'Party']);
    await expect(page.locator('[data-tab="daily"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-tab="daily"] .tab__badge')).toHaveText('0/10');
    await expect(page.locator('[data-panel="daily"] .tile')).toHaveCount(4);
    await expect(page.locator('[data-panel="arcade"]')).toBeHidden();
    await tab(page, 'party');
    await expect(page.locator('[data-panel="daily"]')).toBeHidden();
    await expect(page.locator('.mode[data-mode="imposter"]')).toBeVisible();
    await tab(page, 'arcade');
    await expect(page.locator('[data-tab="arcade"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.mode[data-mode="imposter"]')).toBeHidden();
    await expect(page.locator('nav[aria-label="Arcade modes"] a.mode')).toHaveCount(4);
    await expect(page.locator('nav[aria-label="Party games"] a.mode')).toHaveCount(2);
    await expect(page.locator('.mode[data-mode="pack"]')).toContainText('Packs');
    await expect(page.locator('.mode[data-mode="closest"]')).toContainText('Closest Wins');
    await expect(page.locator('.mode[data-mode="streak"]')).toContainText('Sudden Death');
    await expect(page.locator('.mode[data-mode="blitz"]')).toContainText('Blitz');
    await expect(page.locator('.mode[data-mode="mystery"]')).toContainText('Mystery Player');
    await expect(page.locator('.mode[data-mode="imposter"]')).toContainText('Imposter');
    expect(requests.filter((path) => path.includes('/extras/'))).toEqual([]);

    await page.locator('.mode[data-mode="streak"]').tap();
    await expect(page.locator('.round--streak')).toBeVisible();
    expect(requests.filter((path) => path.includes('/extras/'))).toEqual([`/data/extras/${VERSION.id}/arcade.json`]);
    // the link is fixed to the day, like a round link
    expect(new URL(page.url()).search).toBe(`?mode=streak&day=${TODAY}`);
  });

  test('an unknown mode or league gets a clear message', async ({ page }) => {
    await openAt(page, NOW, './?mode=overtime');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('That link does not match a lineup');
    await expect(page.locator('.notice__body')).toContainText('is not a game');
    await page.goto(`./?mode=mystery&league=mlb`);
    await expect(page.locator('.notice__body')).toContainText('is not a league');
    await page.getByRole('link', { name: 'Go to today’s lineup' }).tap();
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', TODAY);
  });

  test('a dated game that has not opened yet says when it opens', async ({ page }) => {
    const tomorrow = index.days[index.days.indexOf(TODAY) + 1]!;
    await openAt(page, NOW, `./?mode=blitz&day=${tomorrow}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`This Blitz opens ${formatDayShort(tomorrow)}`);
    await expect(page.locator('.sheet')).toHaveCount(0);
  });
});

test.describe('sudden death', () => {
  test('counts a streak, ends on the first miss, and shares the result without spoilers', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openAt(page, NOW, './?mode=streak');
    const daily = new Set(ROUNDS.flatMap((round) => questionsOf(TODAY, round)).flatMap(factKeysOf));
    const seen: Question[] = [];
    for (let i = 0; i < 3; i += 1) {
      await expect(page.locator('.round--streak')).toHaveAttribute('data-question', String(i + 1));
      await expect(page.locator('.round--streak')).toHaveAttribute('data-streak', String(i));
      const question = await onScreen(page);
      seen.push(question);
      await pick(page, right(question));
      await expect(page.locator('.verdict__text')).toHaveText('Correct');
      await expect(page.locator('[data-next]')).toHaveText('Next question');
      await next(page);
    }
    // never a total that is in today's daily rounds
    expect(seen.flatMap(factKeysOf).filter((key) => daily.has(key))).toEqual([]);

    const last = await onScreen(page);
    await pick(page, wrong(last));
    await expect(page.locator('.verdict__text')).toHaveText('Not this time');
    await expect(page.locator('[data-next]')).toHaveText('See your run');
    await next(page);

    const result = page.locator('.result--streak');
    await expect(result).toHaveAttribute('data-score', '3');
    await expect(result).toHaveAttribute('data-practice', 'false');
    await expect(page.locator('.score')).toHaveText('You got 3 in a row');
    await expect(page.locator('.score__line')).toContainText('Out on question 4');
    const text = await page.locator('.share__text').inputValue();
    expect(text).toContain('Sudden Death');
    expect(text).toContain('3 in a row');
    expect(text.split('\n').at(-1)).toBe(`${new URL(page.url()).origin}/?mode=streak&day=${TODAY}`);
    for (const question of [...seen, last]) for (const key of factKeysOf(question)) expect(text).not.toContain(key);
    await page.locator('[data-share="copy"]').click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);

    // playing again is practice: a new shuffle, and nothing to share
    await page.locator('[data-again]').click();
    await expect(page.locator('.round--streak')).toHaveAttribute('data-practice', 'true');
    await expect(page.locator('.round--streak')).toHaveAttribute('data-streak', '0');
    await pick(page, wrong(await onScreen(page)));
    await next(page);
    await expect(page.locator('.result--streak')).toHaveAttribute('data-practice', 'true');
    await expect(page.locator('.share')).toHaveCount(0);
    await expect(page.locator('.result--streak')).toContainText('Your best run: 3 in a row.');
  });

  test('the day’s deck is the same for everyone, carries on after a reload, and differs from another day’s', async ({ page, browser }) => {
    const firstThree = async (on: Page, path: string): Promise<string[]> => {
      await on.goto(path);
      const ids: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        await expect(on.locator('.round--streak')).toHaveAttribute('data-question', String(i + 1));
        const question = await onScreen(on);
        ids.push(question.id);
        await pick(on, right(question));
        await next(on);
      }
      return ids;
    };
    await page.clock.install({ time: new Date(NOW) });
    const today = await firstThree(page, './?mode=streak');

    // somebody else, on another device, gets the same three
    const other = await browser.newContext({ baseURL: new URL(page.url()).origin });
    const theirs = await other.newPage();
    await theirs.clock.install({ time: new Date(NOW) });
    expect(await firstThree(theirs, './?mode=streak')).toEqual(today);
    await other.close();

    // a reload carries the run on at question four, three in a row
    await page.reload();
    await expect(page.locator('.round--streak')).toHaveAttribute('data-question', '4');
    await expect(page.locator('.round--streak')).toHaveAttribute('data-streak', '3');
    await expect(page.locator('.round--streak')).toHaveAttribute('data-practice', 'false');
    expect(today).not.toContain((await onScreen(page)).id);

    const earlier = index.days[index.days.indexOf(TODAY) - 1]!;
    expect(await firstThree(page, `./?mode=streak&day=${earlier}`)).not.toEqual(today);
  });

  test('the day’s run goes in the record book once, and later runs are practice', async ({ page }) => {
    await openAt(page, NOW, './?mode=streak');
    await pick(page, right(await onScreen(page)));
    await next(page);
    await pick(page, wrong(await onScreen(page)));
    await next(page);
    await expect(page.locator('.result--streak')).toHaveAttribute('data-score', '1');
    await expect(page.locator('[data-news="streak"]')).toHaveText('Streak started: day 1');
    expect((await saved(page))!.days[TODAY]!.done!.streak).toEqual({ score: 1, max: expect.any(Number), on: TODAY });

    // coming back later shows the same result, still with its share box
    await page.reload();
    await expect(page.locator('.result--streak')).toHaveAttribute('data-score', '1');
    await expect(page.locator('.result--streak')).toHaveAttribute('data-practice', 'false');
    await expect(page.locator('.share')).toHaveCount(1);
    await expect(page.locator('.news')).toHaveCount(0);

    // a practice run can set a new best, but never changes the day's result
    await page.locator('[data-again]').click();
    for (let i = 0; i < 2; i += 1) {
      await pick(page, right(await onScreen(page)));
      await next(page);
    }
    await pick(page, wrong(await onScreen(page)));
    await next(page);
    await expect(page.locator('.result--streak')).toHaveAttribute('data-practice', 'true');
    await expect(page.locator('[data-news="best"]')).toHaveText('New personal best');
    const after = (await saved(page))!;
    expect(after.days[TODAY]!.done!.streak!.score).toBe(1);
    expect(after.totals.streak).toMatchObject({ played: 1, best: 2 });
    await page.locator('.bar .back').tap();
    await expect(page.locator('.mode[data-mode="streak"]')).toContainText('Today: 1 in a row');
    await expect(page.locator('.mode[data-mode="streak"]')).toHaveClass(/is-done/);
  });
});

test.describe('blitz', () => {
  test('runs on the clock: right answers add up, a miss costs time, and it ends at zero', async ({ page }) => {
    await openAt(page, NOW, './?mode=blitz');
    await expect(page.locator('.blitz--intro')).toBeVisible();
    await expect(page.locator('[data-seconds="60"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-seconds="30"]').click();
    await expect(page.locator('[data-seconds="30"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-seconds="60"]')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('[data-start]').click();

    const run = page.locator('.blitz--run');
    await expect(run).toHaveAttribute('data-question', '1');
    await expect(page.locator('[data-left]')).toHaveText('30');
    // closest-guess questions are left out: two big buttons only
    const first = await onScreen(page);
    expect(first.mechanic).not.toBe('closest');
    await expect(page.locator('.choice')).toHaveCount(2);

    await pick(page, right(first));
    await expect(run).toHaveAttribute('data-correct', '1');
    await expect(page.locator('.choice').first()).toBeDisabled();
    await page.clock.runFor(HIT_PAUSE_MS + 50);
    await expect(run).toHaveAttribute('data-question', '2');

    // a miss shows the answer and holds the next question back for longer
    const second = await onScreen(page);
    expect(second.id).not.toBe(first.id);
    await pick(page, wrong(second));
    await expect(run).toHaveAttribute('data-correct', '1');
    await expect(page.locator('.choice.is-correct')).toHaveCount(1);
    await page.clock.runFor(HIT_PAUSE_MS + 50);
    await expect(run).toHaveAttribute('data-question', '2');
    await page.clock.runFor(MISS_PAUSE_MS - HIT_PAUSE_MS);
    await expect(run).toHaveAttribute('data-question', '3');

    await page.clock.runFor(10_000);
    const left = Number(await page.locator('[data-left]').textContent());
    expect(left).toBeGreaterThan(15);
    expect(left).toBeLessThan(20);

    // the clock running out ends it, mid-question
    await page.clock.runFor(20_000);
    const result = page.locator('.result--blitz');
    await expect(result).toHaveAttribute('data-score', '1');
    await expect(page.locator('.score')).toHaveText('You got 1 right');
    await expect(page.locator('.score__line')).toHaveText('2 answered in 30 seconds.');
    const text = await page.locator('.share__text').inputValue();
    expect(text).toContain('Blitz');
    expect(text).toContain('1 right in 30 seconds');
    expect(text.split('\n').at(-1)).toBe(`${new URL(page.url()).origin}/?mode=blitz&day=${TODAY}`);

    // every answered question can be checked afterwards, with its source
    await page.locator('.review summary').click();
    await expect(page.locator('.review__item')).toHaveCount(2);
    await expect(page.locator('.review__item--hit')).toHaveCount(1);
    await expect(page.locator('.review__item--miss')).toHaveCount(1);
    await expect(page.locator('.review__item .review__source a')).toHaveCount(2);
  });

  test('the clock turns to a warning near the end, and no answer counts after time', async ({ page }) => {
    await openAt(page, NOW, './?mode=blitz');
    await page.locator('[data-start]').click();
    await expect(page.locator('.clock')).not.toHaveClass(/is-low/);
    await page.clock.runFor(51_000);
    await expect(page.locator('.clock')).toHaveClass(/is-low/);
    await page.clock.runFor(9_500);
    await expect(page.locator('.result--blitz')).toHaveAttribute('data-score', '0');
    await expect(page.locator('.choice')).toHaveCount(0);
  });
});

test.describe('mystery player', () => {
  const league = 'nba';
  const data = mystery.leagues[league];
  /** Everyone in a day's daily rounds, for one league. */
  const inRounds = (day: string, of: string): Set<string> =>
    new Set(ROUNDS.flatMap((round) => questionsOf(day, round)).filter((question) => question.league === of).flatMap((question) => subjectsOf(question).map((subject) => subject.id)));
  const player = dailyMystery(data, TODAY, VERSION.from, inRounds(TODAY, league));
  const someoneElse = data.names.find((entry) => entry.id !== player.id && !entry.name.includes(player.name.split(' ')[0]!))!;

  test('one player a day per league: questions cost points, and the answers come from the record', async ({ page }) => {
    await openAt(page, NOW, './?mode=mystery');
    await expect(page.locator('.mystery--pick .tile')).toHaveCount(3);
    await page.locator(`.tile[data-league="${league}"]`).tap();
    const game = page.locator('.mystery');
    await expect(game).toHaveAttribute('data-points', String(START_POINTS));
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ mode: 'mystery', league, day: TODAY });
    // the name is nowhere in the page until it is guessed or given up
    expect(await page.locator('#app').innerText()).not.toContain(player.name);

    let points = START_POINTS;
    for (const clue of CLUES.slice(0, 3)) {
      await expect(page.locator(`[data-clue="${clue.id}"]`)).toContainText(`−${clue.cost}`);
      await page.locator(`[data-clue="${clue.id}"]`).click();
      points -= clue.cost;
      await expect(game).toHaveAttribute('data-points', String(points));
      await expect(page.locator(`[data-clue-answer="${clue.id}"]`)).toHaveText(clueText(league, player, clue.id).replaceAll("'", '’'));
      await expect(page.locator(`[data-clue="${clue.id}"]`)).toHaveCount(0);
    }

    // a wrong guess costs points and is listed; the same name cannot be tried twice
    await page.locator('[data-guess]').fill(someoneElse.name);
    await page.locator(`[data-suggest="${someoneElse.id}"]`).click();
    points -= WRONG_GUESS_COST;
    await expect(game).toHaveAttribute('data-points', String(points));
    await expect(page.locator('.misses li')).toHaveText([someoneElse.name.replaceAll("'", '’')]);
    await page.locator('[data-guess]').fill(someoneElse.name);
    await expect(page.locator(`[data-suggest="${someoneElse.id}"]`)).toBeDisabled();

    // a name that is not in the game cannot be guessed at all
    await page.locator('[data-guess]').fill('zzzz');
    await expect(page.locator('.suggest__name')).toHaveCount(0);
    await expect(page.locator('.guess__none')).toBeVisible();
    await page.locator('[data-guess]').press('Enter');
    await expect(game).toHaveAttribute('data-points', String(points));

    // typing ignores upper and lower case
    await page.locator('[data-guess]').fill(player.name.toUpperCase());
    await page.locator(`[data-suggest="${player.id}"]`).click();
    const result = page.locator('.result--mystery');
    await expect(result).toHaveAttribute('data-status', 'solved');
    await expect(result).toHaveAttribute('data-score', String(points));
    await expect(page.locator('[data-answer]')).toHaveText(player.name.replaceAll("'", '’'));
    await expect(page.locator('.score__line')).toHaveText('3 of 6 questions asked, 1 wrong guess.');
    await expect(page.locator('.clue.is-open')).toHaveCount(CLUES.length);

    const text = await page.locator('.share__text').inputValue();
    expect(text).toContain('Mystery Player');
    expect(text).toContain(`${points} points`);
    expect(text).not.toContain(player.name);
    expect(text).not.toContain(player.name.split(' ').at(-1)!);
    const link = new URL(text.split('\n').at(-1)!);
    expect(link.origin + link.pathname).toBe(`${new URL(page.url()).origin}/`);
    expect(Object.fromEntries(link.searchParams)).toEqual({ mode: 'mystery', league, day: TODAY });

    // back at the picker, this league shows the score for as long as the page stays open
    await page.locator('.bar .back').tap();
    await page.locator('.mode[data-mode="mystery"]').tap();
    await expect(page.locator(`.mystery--pick .tile[data-league="${league}"]`)).toContainText(`${points} points`);
    await expect(page.locator('.mystery--pick .tile[data-league="nhl"]')).toContainText('Play');
  });

  test('Enter guesses only when one name is left, giving up scores nothing, and practice players follow', async ({ page }) => {
    await openAt(page, NOW, `./?mode=mystery&league=${league}`);
    const game = page.locator('.mystery');
    const input = page.locator('[data-guess]');
    // two letters match several names: Enter moves to the list instead of spending points
    await input.fill('an');
    expect(await page.locator('.suggest__name').count()).toBeGreaterThan(1);
    await input.press('Enter');
    await expect(game).toHaveAttribute('data-points', String(START_POINTS));
    await expect(page.locator('.suggest__name').first()).toBeFocused();

    await page.locator('[data-giveup]').click();
    const result = page.locator('.result--mystery');
    await expect(result).toHaveAttribute('data-status', 'lost');
    await expect(result).toHaveAttribute('data-score', '0');
    await expect(page.locator('[data-answer]')).toHaveText(player.name.replaceAll("'", '’'));
    await expect(page.locator('.verdict__text')).toHaveText('Not this time');

    await page.locator('[data-again]').click();
    await expect(game).toHaveAttribute('data-practice', 'true');
    await expect(game).toHaveAttribute('data-points', String(START_POINTS));
    await page.locator('[data-giveup]').click();
    await expect(result).toHaveAttribute('data-practice', 'true');
    await expect(page.locator('[data-answer]')).not.toHaveText(player.name.replaceAll("'", '’'));
    await expect(page.locator('.share')).toHaveCount(0);
  });
});

test.describe('mystery player and the daily rounds', () => {
  test('the player of the day is never someone in that day’s rounds', async ({ page }) => {
    const subjects = (day: string, of: string): Set<string> =>
      new Set(ROUNDS.flatMap((round) => questionsOf(day, round)).filter((question) => question.league === of).flatMap((question) => subjectsOf(question).map((subject) => subject.id)));
    // every published day and league: find any day where the turn had to pass on
    const passed: Array<{ day: string; league: 'nhl' | 'nba' | 'nfl'; turn: string; standIn: string }> = [];
    for (const day of index.days) {
      for (const of of ['nhl', 'nba', 'nfl'] as const) {
        const avoid = subjects(day, of);
        const turn = dailyMystery(mystery.leagues[of], day, VERSION.from);
        const chosen = dailyMystery(mystery.leagues[of], day, VERSION.from, avoid);
        expect(avoid.has(chosen.id), `${day} ${of}: ${chosen.name}`).toBe(false);
        if (turn.id !== chosen.id) passed.push({ day, league: of, turn: turn.name, standIn: chosen.name });
      }
    }
    // The rounds are generated around the day's mystery players, so the turn never has to pass on
    // (a player who stood in would come round again on his own day).
    expect(passed).toEqual([]);
    const day = index.days[0]!;
    const turn = dailyMystery(mystery.leagues.nhl, day, VERSION.from);
    await openAt(page, `${day}T12:00:00Z`, './?mode=mystery&league=nhl');
    await page.locator('[data-giveup]').click();
    await expect(page.locator('[data-answer]')).toHaveText(turn.name.replaceAll("'", '’'));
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
