import { expect, test, type Page } from '@playwright/test';
import { askLine } from '../../src/copy';
import { NOW, TODAY, openAt, questionsOf, right, wrong } from './helpers';

/** The focused element and how its focus ring is drawn. */
async function focusRing(page: Page): Promise<{ tag: string; text: string; style: string; width: number; visible: boolean }> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement;
    const style = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      text: (element.textContent ?? '').trim(),
      style: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
      visible: element.matches(':focus-visible'),
    };
  });
}

test.describe('keyboard play', () => {
  test('a whole round with the keyboard alone, with a visible focus ring throughout', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const questions = questionsOf(TODAY, 'nba');
    await openAt(page, NOW);
    await expect(page.locator('.keys')).toBeVisible(); // the keyboard hint shows where there is a keyboard

    // Tab reaches the skip link, then the four play buttons, each with a clear ring.
    await page.keyboard.press('Tab');
    expect((await focusRing(page)).text).toBe('Skip to the game');
    for (const name of ['NHL', 'NBA']) {
      await page.keyboard.press('Tab');
      const ring = await focusRing(page);
      expect(ring.tag).toBe('a');
      expect(ring.text).toContain(name);
      expect(ring.visible).toBe(true);
      expect(ring.style).toBe('solid');
      expect(ring.width).toBeGreaterThanOrEqual(3);
    }
    await page.keyboard.press('Enter'); // NBA has focus
    await expect(page.locator('.round')).toHaveAttribute('data-round', 'nba');

    for (const [i, question] of questions.entries()) {
      await expect(page.locator('.sheet__ask')).toHaveText(askLine(question));
      // focus lands on the question so a screen reader starts in the right place
      expect(await page.evaluate(() => document.activeElement?.classList.contains('sheet__ask'))).toBe(true);
      const choice = i === 1 ? wrong(question) : right(question);
      await page.keyboard.press(String(choice + 1));
      await expect(page.locator('.reveal')).toBeVisible();
      // more number keys do nothing once answered
      await page.keyboard.press('1');
      await page.keyboard.press('2');
      await page.keyboard.press('3');
      await expect(page.locator('.choice.is-picked')).toHaveCount(1);
      await expect(page.locator(`.choice[data-choice="${choice}"]`)).toHaveClass(/is-picked/);
      // focus moves to the next button, ring visible, and Enter advances
      const ring = await focusRing(page);
      expect(ring.tag).toBe('button');
      expect(ring.text).toBe(i === questions.length - 1 ? 'See your score' : 'Next question');
      expect(ring.visible).toBe(true);
      expect(ring.style).toBe('solid');
      expect(ring.width).toBeGreaterThanOrEqual(3);
      await page.clock.fastForward(500);
      await page.keyboard.press('Enter');
    }

    await expect(page.locator('.result')).toHaveAttribute('data-score', String(questions.length - 1)); // one miss, on question two
    expect(await page.evaluate(() => document.activeElement?.classList.contains('score'))).toBe(true);
    // Tab to the copy button and press it
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      if ((await focusRing(page)).text === 'Copy result') break;
    }
    const ring = await focusRing(page);
    expect(ring.text).toBe('Copy result');
    expect(ring.visible).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator('.share__status')).toHaveText('Copied. Paste it into your group chat.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`?day=${TODAY}&round=nba`);
  });

  test('number keys start rounds from the lineup, arrows answer higher or lower, N moves on', async ({ page }) => {
    await openAt(page, NOW);
    await expect(page.locator('.tile[data-round="nfl"]')).toBeVisible(); // a key can only pick a round once the lineup is there
    await page.keyboard.press('3');
    await expect(page.locator('.round')).toHaveAttribute('data-round', 'nfl');
    const questions = questionsOf(TODAY, 'nfl');
    for (const [i, question] of questions.entries()) {
      await expect(page.locator('.round')).toHaveAttribute('data-question', String(i + 1));
      if (question.mechanic === 'line') {
        await page.keyboard.press(right(question) === 0 ? 'ArrowUp' : 'ArrowDown');
      } else {
        // a key with no choice behind it does nothing
        if (question.mechanic !== 'closest') await page.keyboard.press('3');
        await expect(page.locator('.reveal')).toHaveCount(0);
        await page.keyboard.press(String(right(question) + 1));
      }
      await expect(page.locator('.verdict__text')).toHaveText('Correct');
      await page.clock.fastForward(500);
      await page.keyboard.press(i === 0 ? 'n' : 'ArrowRight');
    }
    await expect(page.locator('.result')).toHaveAttribute('data-score', String(questions.length));
  });

  test('holding Enter down cannot race through a reveal', async ({ page }) => {
    const first = questionsOf(TODAY, 'nhl')[0]!;
    await openAt(page, NOW, `./?day=${TODAY}&round=nhl`);
    await expect(page.locator('.sheet__ask')).toHaveText(askLine(first));
    await page.clock.pauseAt(new Date(Date.parse(NOW) + 5_000)); // freeze time: every key now lands "at once"
    await page.keyboard.press(String(right(first) + 1));
    await expect(page.locator('.reveal')).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('n');
    await expect(page.locator('.round')).toHaveAttribute('data-question', '1');
    await page.clock.fastForward(450);
    await page.keyboard.press('Enter');
    await expect(page.locator('.round')).toHaveAttribute('data-question', '2');
  });

  test('keys with Ctrl, Alt or Cmd are left to the browser', async ({ page }) => {
    await openAt(page, NOW);
    await expect(page.locator('.tile[data-round="nhl"]')).toBeVisible();
    await page.keyboard.press('Control+1');
    await page.keyboard.press('Alt+2');
    await expect(page.locator('.lineup')).toBeVisible();
    await expect(page.locator('.round')).toHaveCount(0);
  });
});

test.describe('keyboard play in the arcade', () => {
  test('mode cards take focus with a clear ring, and Sudden Death plays with number keys and Enter', async ({ page }) => {
    await openAt(page, NOW);
    await page.locator('.mode[data-mode="streak"]').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const ring = await focusRing(page);
    expect(ring.text).toContain('Sudden Death');
    expect(ring.visible).toBe(true);
    expect(ring.style).toBe('solid');
    expect(ring.width).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Enter');
    await expect(page.locator('.round--streak')).toHaveAttribute('data-question', '1');
    expect(await page.evaluate(() => document.activeElement?.classList.contains('sheet__ask'))).toBe(true);

    await page.keyboard.press('1');
    await expect(page.locator('.reveal')).toBeVisible();
    await expect(page.locator('.choice[data-choice="0"]')).toHaveClass(/is-picked/);
    const nextRing = await focusRing(page);
    expect(nextRing.tag).toBe('button');
    expect(nextRing.visible).toBe(true);
    await page.clock.fastForward(500);
    await page.keyboard.press('Enter');
    // either the next question or the end of the run, depending on the answer: both are reached by keyboard alone
    await expect(page.locator('.round--streak[data-question="2"], .result--streak')).toBeVisible();
  });

  test('Blitz starts with Enter and answers with number keys', async ({ page }) => {
    await openAt(page, NOW, './?mode=blitz');
    await expect(page.locator('.blitz--intro')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.blitz--run')).toHaveAttribute('data-question', '1');
    await page.keyboard.press('2');
    await expect(page.locator('.choice[data-choice="1"]')).toHaveClass(/is-picked/);
    // keys do nothing while the answer is showing
    await page.keyboard.press('1');
    await expect(page.locator('.choice.is-picked')).toHaveCount(1);
    await page.clock.runFor(1_400);
    await expect(page.locator('.blitz--run')).toHaveAttribute('data-question', '2');
  });

  test('Mystery Player: ask with Enter, type a name, pick it with the arrow key', async ({ page }) => {
    await openAt(page, NOW, './?mode=mystery&league=nhl');
    await page.locator('[data-clue="position"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.mystery')).toHaveAttribute('data-points', '90');
    // focus moves to the answer just given
    expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.clueAnswer)).toBe('position');

    await page.locator('[data-guess]').focus();
    const ring = await focusRing(page);
    expect(ring.tag).toBe('input');
    expect(ring.style).toBe('solid');
    await page.keyboard.type('mc');
    await expect(page.locator('.suggest__name').first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    const suggestion = await focusRing(page);
    expect(suggestion.tag).toBe('button');
    expect(suggestion.visible).toBe(true);
    await page.keyboard.press('Enter');
    // a guess was made: either solved, or ten points off
    await expect(page.locator('.result--mystery, .mystery[data-points="80"]')).toBeVisible();
  });

  test('Imposter: hold Space on a name to look, let go to hide', async ({ page }) => {
    await openAt(page, NOW, './?mode=imposter');
    await page.locator('[data-deal]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.party--pass')).toBeVisible();
    const card = page.locator('[data-card]');
    await page.locator('.seat[data-seat="0"]').focus();
    await page.keyboard.down('Space');
    await page.clock.runFor(400);
    await expect(card).toHaveAttribute('data-open', 'true');
    await expect(page.locator('.card__role')).toContainText('Player 1');
    await page.keyboard.up('Space');
    await expect(card).toHaveAttribute('data-open', 'false');
    await expect(page.locator('.seat[data-seat="0"]')).toHaveAttribute('data-seen', 'true');
    // moving away with Tab while holding also hides it
    await page.keyboard.press('Tab');
    await page.keyboard.down('Enter');
    await page.clock.runFor(400);
    await expect(card).toHaveAttribute('data-open', 'true');
    await page.locator('.seat[data-seat="2"]').focus();
    await expect(card).toHaveAttribute('data-open', 'false');
    await page.keyboard.up('Enter');
  });
});
