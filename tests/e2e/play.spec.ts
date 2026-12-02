import { expect, test } from '@playwright/test';
import { askLine, contextLine, revealLines } from '../../src/copy';
import { LEAGUES, ROUNDS, ROUND_NAME, type RoundId } from '../../src/shared/catalog';
import { formatDayLong } from '../../src/shared/dates';
import { formatNumber } from '../../src/shared/format';
import { subjectsOf } from '../../src/shared/keys';
import { showName } from '../../src/views/round';
import { ALL_RIGHT, ALL_WRONG, MIXED_PICKS, NOW, ROUND_SIZE, TODAY, choose, next, openAt, playRound, questionsOf, readDay, right, roundPath, scoreOf, wrong } from './helpers';

test.describe('home', () => {
  test('shows four obvious play buttons for today, all on screen without scrolling', async ({ page }) => {
    await openAt(page, NOW);
    await expect(page.getByRole('heading', { level: 1, name: 'Daily Sports Picks' })).toBeVisible();
    await expect(page.locator('.masthead__date')).toHaveText(formatDayLong(TODAY));
    const tiles = page.locator('.tiles a.tile');
    await expect(tiles).toHaveCount(4);
    const viewport = page.viewportSize()!;
    for (const [i, round] of ROUNDS.entries()) {
      const tile = tiles.nth(i);
      await expect(tile).toHaveAttribute('href', `?day=${TODAY}&round=${round}`);
      await expect(tile.locator('.tile__name')).toHaveText(ROUND_NAME[round]);
      await expect(tile.locator('.tile__sub')).toHaveText(/^Play /);
      // the drawing is decoration: the link is named by its words alone
      await expect(page.getByRole('link', { name: new RegExp(`^${ROUND_NAME[round]}\\s*Play `) })).toHaveCount(1);
      const box = (await tile.boundingBox())!;
      expect(box.y + box.height, `${round} tile is fully on screen`).toBeLessThanOrEqual(viewport.height);
      expect(box.height).toBeGreaterThanOrEqual(76);
    }
  });

  test('one tap opens question one', async ({ page }) => {
    await openAt(page, NOW);
    await page.locator('.tile[data-round="nfl"]').tap();
    await expect(page.locator('.round')).toHaveAttribute('data-question', '1');
    await expect(page.locator('.progress__text')).toHaveText(`Question 1 of ${ROUND_SIZE}`);
    await expect(page.locator('.progress__step')).toHaveCount(ROUND_SIZE);
    const first = questionsOf(TODAY, 'nfl')[0]!;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(askLine(first));
    await expect(page).toHaveURL(new RegExp(`\\?day=${TODAY}&round=nfl$`));
  });
});

for (const round of ROUNDS) {
  test(`${ROUND_NAME[round]} round: five questions, verified reveals, score out of five`, async ({ page }) => {
    const questions = questionsOf(TODAY, round);
    expect(questions).toHaveLength(ROUND_SIZE);
    const manifest = readDay(TODAY);
    const picks = MIXED_PICKS;
    await openAt(page, NOW);
    await page.locator(`.tile[data-round="${round}"]`).tap();

    for (const [i, question] of questions.entries()) {
      await expect(page.locator('.round')).toHaveAttribute('data-question', String(i + 1));
      await expect(page.locator('.progress__text')).toHaveText(`Question ${i + 1} of ${ROUND_SIZE}`);
      // the question prints its season, league, stat and unit
      await expect(page.locator('.sheet__context')).toHaveText(contextLine(question));
      await expect(page.locator('.sheet__ask')).toHaveText(askLine(question));
      await expect(page.locator('.sheet')).toHaveAttribute('data-surface', question.league);
      if (round !== 'mixed') expect(question.league).toBe(round);
      await expect(page.locator('.choice')).toHaveCount(question.mechanic === 'closest' ? 3 : 2);
      await expect(page.locator('.reveal')).toHaveCount(0);
      await expect(page.locator('[data-next]')).toHaveCount(0);

      const choice = picks[i] ? right(question) : wrong(question);
      await choose(page, choice);

      // the reveal: a verdict in words, every number from the record, and a compact source link
      await expect(page.locator('.verdict__text')).toHaveText(picks[i] ? 'Correct' : 'Not this time');
      const lines = revealLines(question, choice).map(showName);
      await expect(page.locator('.reveal__line')).toHaveText(lines);
      for (const subject of subjectsOf(question)) {
        await expect(page.locator('.reveal')).toContainText(formatNumber(subject.value));
      }
      const source = manifest.sources[question.source]!;
      const link = page.locator('.reveal__source a');
      await expect(link).toHaveAttribute('href', source.url);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
      await expect(link).toContainText(source.name);
      await expect(page.locator('.reveal__source')).toContainText(source.license);
      await expect(page.locator('#announcer')).toContainText(picks[i] ? 'Correct.' : 'Not this time.');

      await expect(page.locator('[data-next]')).toHaveText(i === questions.length - 1 ? 'See your score' : 'Next question');
      await next(page);
    }

    await expect(page.locator('.result')).toHaveAttribute('data-score', '3');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('You got 3 of 5');
    await expect(page.locator('.sheet--result .square')).toHaveCount(5);
    await expect(page.locator('.sheet--result .square--hit')).toHaveCount(3);
    await expect(page.locator('.sheet--result .square--miss')).toHaveCount(2);
    await expect(page.locator('.sheet--result .squares')).toContainText('Question 2: missed');
    await expect(page.locator('.sheet--result .squares')).toContainText('Question 5: missed');
    await expect(page.locator('.tier')).toContainText('All-Star');
    if (round === 'mixed') expect(new Set(questions.map((question) => question.league))).toEqual(new Set(LEAGUES));
    // no two questions in a row of the same kind
    questions.forEach((question, i) => {
      if (i > 0) expect(question.mechanic, `question ${i + 1}`).not.toBe(questions[i - 1]!.mechanic);
    });
  });
}

test.describe('scoring', () => {
  const cases: Array<[string, boolean[], number]> = [
    ['a perfect round', ALL_RIGHT, 5],
    ['nothing right', ALL_WRONG, 0],
    ['only the last one', [false, false, false, false, true], 1],
    ['all but one', [true, true, false, true, true], 4],
  ];
  for (const [name, picks, expected] of cases) {
    test(`one point per correct answer: ${name}`, async ({ page }) => {
      await openAt(page, NOW, roundPath(TODAY, 'nba'));
      await playRound(page, questionsOf(TODAY, 'nba'), picks);
      await expect(page.locator('.result')).toHaveAttribute('data-score', String(expected));
      expect(scoreOf(picks)).toBe(expected);
      await expect(page.locator('.score__number')).toHaveText(`${expected} of ${ROUND_SIZE}`);
      await expect(page.locator('.sheet--result .square--hit')).toHaveCount(expected);
      // the trophy is for a perfect round only, and every score has its own title
      await expect(page.locator('.sheet--result .prize')).toHaveCount(expected === ROUND_SIZE ? 1 : 0);
      await expect(page.locator('.tier')).toContainText(['Benched', 'Rookie', 'Starter', 'All-Star', 'MVP', 'Hall of Famer'][expected]!);
    });
  }

  test('the lineup remembers finished and unfinished rounds for this tab', async ({ page }) => {
    await openAt(page, NOW);
    await page.locator('.tile[data-round="nhl"]').tap();
    await playRound(page, questionsOf(TODAY, 'nhl'), MIXED_PICKS);
    // other rounds are offered from the result screen
    await expect(page.locator('.tiles--small .tile')).toHaveCount(3);
    await page.locator('.tiles--small .tile[data-round="nba"]').tap();
    await choose(page, right(questionsOf(TODAY, 'nba')[0]!));
    await page.locator('.bar .back').tap();
    await expect(page.locator('.tile[data-round="nhl"]')).toContainText('You got 3 of 5');
    await expect(page.locator('.tile[data-round="nhl"] .square')).toHaveCount(5);
    await expect(page.locator('.tile[data-round="nhl"] .square--hit')).toHaveCount(3);
    await expect(page.locator('.tile[data-round="nba"]')).toContainText('Continue at question 1');
    await expect(page.locator('.tile[data-round="nfl"]')).toContainText('Play 5 questions');
    // a finished round opens on its result, not on the questions again
    await page.locator('.tile[data-round="nhl"]').tap();
    await expect(page.locator('.result')).toHaveAttribute('data-score', '3');
    // the small buttons under a result show a finished round's score in words
    await expect(page.locator('.tiles--small .tile[data-round="nba"]')).toContainText('Continue');
  });
});

test.describe('one answer per question', () => {
  test('repeat taps and taps on another choice change nothing', async ({ page }) => {
    const questions = questionsOf(TODAY, 'nhl');
    const first = questions[0]!;
    await openAt(page, NOW, roundPath(TODAY, 'nhl'));
    const mine = page.locator(`.choice[data-choice="${wrong(first)}"]`);
    const other = page.locator(`.choice[data-choice="${right(first)}"]`);
    await mine.dblclick();
    await expect(page.locator('.verdict__text')).toHaveText('Not this time');
    await expect(mine).toBeDisabled();
    await expect(other).toBeDisabled();
    // force a click on the correct choice anyway: still one answer, still wrong
    await other.click({ force: true });
    await other.dispatchEvent('click');
    await expect(page.locator('.verdict__text')).toHaveText('Not this time');
    await expect(page.locator('.choice.is-picked')).toHaveCount(1);
    await expect(mine).toHaveClass(/is-picked/);
    await next(page);
    for (const question of questions.slice(1)) {
      await choose(page, right(question));
      await next(page);
    }
    await expect(page.locator('.result')).toHaveAttribute('data-score', String(ROUND_SIZE - 1));
  });

  test('a fast double tap cannot skip the reveal', async ({ page }) => {
    const first = questionsOf(TODAY, 'nfl')[0]!;
    await openAt(page, NOW, roundPath(TODAY, 'nfl'));
    await page.clock.pauseAt(new Date(Date.parse(NOW) + 60_000)); // freeze time: every tap now lands "at once"
    await choose(page, right(first));
    await page.locator('[data-next]').click();
    await page.locator('[data-next]').click();
    await expect(page.locator('.round')).toHaveAttribute('data-question', '1');
    await expect(page.locator('.reveal')).toBeVisible();
    await page.clock.fastForward(450);
    await page.locator('[data-next]').click();
    await expect(page.locator('.round')).toHaveAttribute('data-question', '2');
    await expect(page.locator('.reveal')).toHaveCount(0);
  });
});

test.describe('reload', () => {
  test('starts a fresh attempt on the same questions', async ({ page }) => {
    const questions = questionsOf(TODAY, 'mixed');
    await openAt(page, NOW, roundPath(TODAY, 'mixed'));
    await choose(page, wrong(questions[0]!));
    await next(page);
    await expect(page.locator('.sheet__ask')).toHaveText(askLine(questions[1]!));
    await page.reload();
    await expect(page.locator('.round')).toHaveAttribute('data-question', '1');
    await expect(page.locator('.sheet__ask')).toHaveText(askLine(questions[0]!));
    await expect(page.locator('.reveal')).toHaveCount(0);
    await expect(page.locator('.progress__step--miss')).toHaveCount(0);
    // and the fresh attempt scores on its own
    await playRound(page, questions, ALL_RIGHT);
    await expect(page.locator('.result')).toHaveAttribute('data-score', String(ROUND_SIZE));
    await page.goto('./');
    await expect(page.locator('.tile[data-round="mixed"]')).toContainText('Play 5 questions');
  });
});

test.describe('result feedback without color', () => {
  test('uses words, symbols and border styles for right and wrong', async ({ page }) => {
    const questions = questionsOf(TODAY, 'nba');
    await openAt(page, NOW, roundPath(TODAY, 'nba'));
    const first = questions[0]!;
    await choose(page, wrong(first));
    const picked = page.locator('.choice.is-picked');
    const answer = page.locator('.choice.is-correct');
    // a drawn cross and the words, for the eye and for a screen reader
    await expect(picked.locator('.choice__tag .icon--cross')).toBeVisible();
    await expect(picked.locator('.choice__tag')).toContainText('Your pick');
    await expect(picked).toContainText('Your pick, not correct');
    await expect(answer.locator('.choice__tag .icon--check')).toBeVisible();
    await expect(answer.locator('.choice__tag')).toContainText('Answer');
    await expect(answer).toContainText('The correct answer');
    // the two marks are different shapes, not one shape in two colors
    const shapes = await page.evaluate(() => [document.querySelector('.choice__tag .icon--cross')!.innerHTML, document.querySelector('.choice__tag .icon--check')!.innerHTML]);
    expect(shapes[0]).not.toBe(shapes[1]);
    expect(await picked.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
    expect(await answer.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
    expect(await answer.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('4px');
    await expect(page.locator('.verdict__mark .icon--cross')).toBeVisible();
    await expect(page.locator('.verdict__text')).toHaveText('Not this time');
    await expect(page.locator('.progress__step--miss .icon--cross')).toBeVisible();
    await expect(page.locator('.progress__step--miss')).toContainText('Question 1: missed');
    await next(page);
    await choose(page, right(questions[1]!));
    await expect(page.locator('.choice.is-picked .choice__tag .icon--check')).toBeVisible();
    await expect(page.locator('.choice.is-picked .choice__tag')).toContainText('Your pick');
    await expect(page.locator('.verdict__mark .icon--check')).toBeVisible();
    await expect(page.locator('.verdict__text')).toHaveText('Correct');
    await expect(page.locator('.progress__step--hit')).toContainText('Question 2: correct');
  });
});

test.describe('the tape', () => {
  for (const round of ['nhl', 'nba', 'nfl'] as RoundId[]) {
    test(`${round}: every pointer sits exactly on its value and every label stays on the sheet`, async ({ page }) => {
      const questions = questionsOf(TODAY, round);
      await openAt(page, NOW, roundPath(TODAY, round));
      for (const question of questions) {
        await choose(page, right(question));
        await page.waitForTimeout(700); // let the pointers slide into place
        const geometry = await page.evaluate(() => {
          const strip = document.querySelector('.tape__strip')!.getBoundingClientRect();
          const sheet = document.querySelector('.sheet')!.getBoundingClientRect();
          return {
            strip: { left: strip.left, width: strip.width },
            sheet: { left: sheet.left, right: sheet.right },
            marks: [...document.querySelectorAll<HTMLElement>('.tape__mark')].map((mark) => {
              const pointer = mark.querySelector('.tape__pointer')!.getBoundingClientRect();
              const label = mark.querySelector('.tape__label')!.getBoundingClientRect();
              return { x: Number.parseFloat(mark.style.getPropertyValue('--x')), pointer: pointer.left + pointer.width / 2, left: label.left, right: label.right, text: mark.textContent };
            }),
          };
        });
        expect(geometry.marks.length).toBe(question.mechanic === 'closest' ? 4 : 2);
        for (const mark of geometry.marks) {
          const expected = geometry.strip.left + (mark.x / 100) * geometry.strip.width;
          expect(Math.abs(mark.pointer - expected), `${mark.text} pointer`).toBeLessThanOrEqual(1.5);
          expect(mark.left, `${mark.text} label left`).toBeGreaterThanOrEqual(geometry.sheet.left);
          expect(mark.right, `${mark.text} label right`).toBeLessThanOrEqual(geometry.sheet.right);
        }
        // higher values sit further right
        const values = subjectsOf(question).map((subject) => subject.value);
        if (question.mechanic === 'more') {
          const [a, b] = geometry.marks;
          expect(Math.sign(a!.pointer - b!.pointer)).toBe(Math.sign(values[0]! - values[1]!));
        }
        await next(page);
      }
    });
  }
});
