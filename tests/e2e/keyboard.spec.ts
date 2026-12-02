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
      expect(ring.text).toBe(i === 2 ? 'See your score' : 'Next question');
      expect(ring.visible).toBe(true);
      expect(ring.style).toBe('solid');
      expect(ring.width).toBeGreaterThanOrEqual(3);
      await page.clock.fastForward(500);
      await page.keyboard.press('Enter');
    }

    await expect(page.locator('.result')).toHaveAttribute('data-score', '2');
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
    await expect(page.locator('.result')).toHaveAttribute('data-score', '3');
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
    await page.keyboard.press('Control+1');
    await page.keyboard.press('Alt+2');
    await expect(page.locator('.lineup')).toBeVisible();
    await expect(page.locator('.round')).toHaveCount(0);
  });
});
