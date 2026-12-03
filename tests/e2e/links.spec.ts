import { expect, test } from '@playwright/test';
import { askLine } from '../../src/copy';
import { ROUNDS, ROUND_NAME } from '../../src/shared/catalog';
import { addDays, formatDayCompact, formatDayLong, formatDayShort } from '../../src/shared/dates';
import { ALL_RIGHT, FIRST_DAY, LAST_DAY, NOW, ROUND_SIZE, TODAY, choose, index, next, openAt, playRound, questionsOf, right, roundPath } from './helpers';

test.describe('dated links', () => {
  test('a challenge link opens that exact lineup, on any later day', async ({ page }) => {
    const day = addDays(FIRST_DAY, 1);
    for (const round of ROUNDS) {
      await openAt(page, `${addDays(FIRST_DAY, 9)}T08:00:00Z`, roundPath(day, round));
      const questions = questionsOf(day, round);
      await expect(page.locator('.round')).toHaveAttribute('data-day', day);
      await expect(page.locator('.round')).toHaveAttribute('data-round', round);
      await expect(page.locator('.sheet__ask')).toHaveText(askLine(questions[0]!));
      await expect(page.locator('.bar__where')).toHaveText(`${ROUND_NAME[round]}, ${formatDayCompact(day)}`);
    }
  });

  test('every published day up to today can be opened from the archive', async ({ page }) => {
    await openAt(page, `${addDays(FIRST_DAY, 5)}T12:00:00Z`);
    await page.getByRole('link', { name: 'Earlier lineups' }).tap();
    await expect(page.getByRole('heading', { level: 1, name: 'Earlier lineups' })).toBeVisible();
    const rows = page.locator('.days__link');
    await expect(rows).toHaveCount(6); // launch day through today, nothing from the future
    await expect(rows.first()).toContainText('Today');
    await expect(rows.last()).toContainText(formatDayShort(FIRST_DAY));
    await rows.last().tap();
    await expect(page).toHaveURL(new RegExp(`\\?day=${FIRST_DAY}$`));
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(3);
    await expect(page.locator('.mode[data-mode="rare"]')).toHaveAttribute('href', `?mode=rare&day=${FIRST_DAY}`);
    await page.locator('.mode[data-mode="rare"]').tap();
    await expect(page.locator('.rare')).toHaveAttribute('data-day', FIRST_DAY);
    // the back link returns to that day's lineup, not to today
    await page.locator('.bar .back').tap();
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', FIRST_DAY);
  });

  test('a round link without a day is fixed to the current UTC day as soon as it opens', async ({ page }) => {
    await openAt(page, NOW, './?round=nba');
    await expect(page.locator('.round')).toHaveAttribute('data-day', TODAY);
    await expect(page).toHaveURL(new RegExp(`\\?day=${TODAY}&round=nba$`));
  });

  test('browser back and forward move between lineup and game', async ({ page }) => {
    await openAt(page, NOW);
    await page.locator('.mode[data-mode="nameplate"]').tap();
    await expect(page.locator('.nameplate')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.lineup')).toBeVisible();
    await page.goForward();
    await expect(page.locator('.nameplate')).toHaveAttribute('data-day', TODAY);
  });
});

test.describe('invalid links', () => {
  const bad = [
    ['./?day=2026-02-30&round=nba', 'That link does not match a lineup', 'is not a date'],
    ['./?day=yesterday', 'That link does not match a lineup', 'is not a date'],
    ['./?day=20261201&round=nhl', 'That link does not match a lineup', 'is not a date'],
    [`./?day=${TODAY}&round=mlb`, 'That link does not match a lineup', 'is not a round'],
    ['./?round=', 'That link does not match a lineup', 'is not a round'],
    [`./?day=${TODAY}&round=NBA`, 'That link does not match a lineup', 'is not a round'],
  ] as const;
  for (const [path, title, detail] of bad) {
    test(`${path} gets a clear message and the archive`, async ({ page }) => {
      await openAt(page, NOW, path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(page.locator('.notice__body')).toContainText(detail);
      await expect(page.locator('.days__link')).toHaveCount(3);
      await expect(page.locator('.round')).toHaveCount(0);
      await page.getByRole('link', { name: 'Go to today’s lineup' }).tap();
      await expect(page.locator('.lineup')).toHaveAttribute('data-day', TODAY);
    });
  }

  test('a day from before launch shows what is open and the archive', async ({ page }) => {
    for (const path of [roundPath(addDays(FIRST_DAY, -1), 'nfl'), `./?day=${addDays(FIRST_DAY, -5)}`]) {
      await openAt(page, NOW, path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^No lineup for /);
      await expect(page.locator('.notice__body')).toContainText(`open from ${formatDayShort(FIRST_DAY)} up to today`);
      await expect(page.locator('.days__link')).toHaveCount(3);
    }
  });

  test('a lineup that has not opened yet says when it opens and does not show its questions', async ({ page }) => {
    const future = addDays(TODAY, 4);
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await openAt(page, NOW, roundPath(future, 'nba'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`This lineup opens ${formatDayShort(future)}`);
    await expect(page.locator('.round')).toHaveCount(0);
    expect(requests.some((url) => url.includes(`days/${future}.json`))).toBe(false);
    // and the day page for a future date behaves the same
    await page.goto(`./?day=${future}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`This lineup opens ${formatDayShort(future)}`);
  });
});

test.describe('after the last day of the old rounds', () => {
  const later = `${addDays(LAST_DAY, 3)}T10:00:00Z`;
  const day = addDays(LAST_DAY, 3);

  test('home still has every daily game, and the archive runs up to today', async ({ page }) => {
    await openAt(page, later);
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', day);
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(3);
    await page.locator('.mode[data-mode="statline"]').tap();
    await expect(page.locator('.statline')).toHaveAttribute('data-day', day);
    await page.goto('./?view=archive');
    await expect(page.locator('.days__link')).toHaveCount(index.days.length + 3);
  });

  test('a link to an old round keeps working, and a round on a later day says rounds are retired', async ({ page }) => {
    await openAt(page, later, roundPath(FIRST_DAY, 'mixed'));
    const questions = questionsOf(FIRST_DAY, 'mixed');
    await playRound(page, questions, ALL_RIGHT);
    await expect(page.locator('.result')).toHaveAttribute('data-score', String(ROUND_SIZE));
    await page.goto(roundPath(day, 'nba'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The daily rounds are retired');
  });

  test('before launch, home says so and offers nothing to play', async ({ page }) => {
    await openAt(page, `${addDays(FIRST_DAY, -2)}T10:00:00Z`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s games are not published yet');
    await expect(page.locator('.days__link')).toHaveCount(0);
  });
});

test.describe('UTC rollover', () => {
  test('a round keeps its date when midnight UTC passes mid-game', async ({ page }) => {
    const questions = questionsOf(TODAY, 'nhl');
    await openAt(page, `${TODAY}T23:59:40Z`);
    await page.goto(roundPath(TODAY, 'nhl'));
    await choose(page, right(questions[0]!));

    await page.clock.fastForward(60_000); // 00:00:40 on the next UTC day
    expect(await page.evaluate(() => new Date().toISOString().slice(0, 10))).toBe(addDays(TODAY, 1));

    await page.locator('[data-next]').click();
    await expect(page.locator('.round')).toHaveAttribute('data-day', TODAY);
    for (const question of questions.slice(1)) {
      await expect(page.locator('.sheet__ask')).toHaveText(askLine(question));
      await expect(page.locator('.round')).toHaveAttribute('data-day', TODAY);
      await choose(page, right(question));
      await next(page);
    }

    // the result and its share link still belong to the day the round started
    await expect(page.locator('.result')).toHaveAttribute('data-day', TODAY);
    await expect(page.locator('.bar__where')).toContainText(formatDayShort(TODAY));
    await expect(page).toHaveURL(new RegExp(`\\?day=${TODAY}&round=nhl$`));
    const shareText = await page.locator('.share__text').inputValue();
    expect(shareText).toContain(formatDayShort(TODAY));
    expect(shareText).toContain(`?day=${TODAY}&round=nhl`);

    // reloading the same address after midnight still shows the same lineup's result
    await page.reload();
    await expect(page.locator('.result')).toHaveAttribute('data-day', TODAY);
    await expect(page.locator('.result')).toHaveAttribute('data-score', String(questions.length));
    // it was opened on its own date, so it counts for that day: a one-day streak, waiting on the new day
    await page.goto('./?view=records');
    await expect(page.locator('.records')).toHaveAttribute('data-streak', '1');
    await expect(page.locator('.strip__day.is-on')).toHaveAttribute('data-day', TODAY);
    await expect(page.locator('.score__line')).toContainText('Play today to keep it going');
  });

  test('the home screen moves to the new day by itself', async ({ page }) => {
    const tomorrow = addDays(TODAY, 1);
    await openAt(page, `${TODAY}T23:59:50Z`);
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', TODAY);
    await page.clock.runFor(31_000); // crosses midnight and lets the page's own check run
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', tomorrow);
    await expect(page.locator('.masthead__date')).toHaveText(formatDayLong(tomorrow));
    await expect(page.locator('.flash')).toContainText('new day');
    await expect(page.locator('.mode[data-mode="statline"]')).toBeVisible();
  });

  test('tapping a game just after midnight never starts yesterday’s puzzle unannounced', async ({ page }) => {
    const tomorrow = addDays(TODAY, 1);
    await openAt(page, `${TODAY}T23:59:58Z`);
    await page.clock.pauseAt(new Date(`${tomorrow}T00:00:03Z`)); // the page has not noticed the new day yet
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', TODAY);
    await page.locator('.mode[data-mode="statline"]').tap();
    await expect(page.locator('.lineup')).toHaveAttribute('data-day', tomorrow);
    await expect(page.locator('.flash')).toBeVisible();
    await expect(page.locator('.statline')).toHaveCount(0);
    await page.locator('.mode[data-mode="statline"]').tap();
    await expect(page.locator('.statline')).toHaveAttribute('data-day', tomorrow);
  });
});
