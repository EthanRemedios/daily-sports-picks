import { expect, test, type Page } from '@playwright/test';
import { askLine } from '../../src/copy';
import { NOW, TODAY, openAt, questionsOf, right, statlineOn } from './helpers';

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
  test('Stat Line with the keyboard alone, with a visible focus ring throughout', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { answer } = statlineOn();
    await openAt(page, NOW);
    // Tab reaches the skip link, the streak, the tabs, then the games, each with a clear ring.
    await page.keyboard.press('Tab');
    expect((await focusRing(page)).text).toBe('Skip to the game');
    await page.keyboard.press('Tab');
    expect((await focusRing(page)).text).toBe('Start a streak: finish any game today');
    await page.keyboard.press('Tab');
    expect((await focusRing(page)).text).toContain('Daily');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-tab="party"]')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('[data-panel="daily"]')).toBeVisible();
    await page.keyboard.press('Tab');
    const card = await focusRing(page);
    expect(card.tag).toBe('a');
    expect(card.text).toContain('Stat Line');
    expect(card.visible).toBe(true);
    expect(card.style).toBe('solid');
    expect(card.width).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Enter');
    await expect(page.locator('.statline')).toBeVisible();
    // the pick chips are links in the tab order; the name box takes typing
    await page.locator('[data-guess]').focus();
    await page.keyboard.type(answer);
    await page.keyboard.press('ArrowDown');
    const ring = await focusRing(page);
    expect(ring.tag).toBe('button');
    expect(ring.visible).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator('.result--statline')).toHaveAttribute('data-solved', 'true');
    expect(await page.evaluate(() => document.activeElement?.classList.contains('score'))).toBe(true);
    for (let i = 0; i < 30; i += 1) {
      await page.keyboard.press('Tab');
      if ((await focusRing(page)).text === 'Copy result') break;
    }
    expect((await focusRing(page)).text).toBe('Copy result');
    await page.keyboard.press('Enter');
    await expect(page.locator('.share__status')).toHaveText('Copied. Paste it into your group chat.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`?mode=statline&league=all&span=all&day=${TODAY}`);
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
    await openAt(page, NOW, `./?day=${TODAY}&round=nhl`);
    await expect(page.locator('.round')).toHaveAttribute('data-question', '1');
    await page.keyboard.press('Control+1');
    await page.keyboard.press('Alt+2');
    await expect(page.locator('.reveal')).toHaveCount(0);
  });
});

test.describe('keyboard play in the arcade', () => {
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

test.describe('keyboard play in the daily games', () => {
  test('Nameplate is typed: letters, Backspace and Enter', async ({ page }) => {
    await openAt(page, NOW, './?mode=nameplate');
    const letters = Number(await page.locator('.nameplate').getAttribute('data-letters'));
    await page.keyboard.type('qw');
    await expect(page.locator('.plate__row.is-current .plate__tile--typed')).toHaveCount(2);
    await page.keyboard.press('Backspace');
    await expect(page.locator('.plate__row.is-current .plate__tile--typed')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.locator('.plate__status')).toHaveText(`The name has ${letters} letters.`);
    await page.keyboard.type('zxvjqwzx'.slice(0, letters - 1));
    await page.keyboard.press('Enter');
    await expect(page.locator('.nameplate')).toHaveAttribute('data-guesses', '1');
    await expect(page.locator('.plate__row[data-row="1"] .plate__tile[data-mark]')).toHaveCount(letters);
    // shortcuts with a modifier are left to the browser
    await page.keyboard.press('Control+r');
    await expect(page.locator('.plate__row.is-current .plate__tile--typed')).toHaveCount(0);
  });

  test('Closest Wins: type a number and press Enter, then N for the next round', async ({ page }) => {
    await openAt(page, NOW, './?mode=closest');
    await page.locator('[data-start]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.party--guess')).toBeVisible();
    // the number box has focus as soon as it is somebody's turn
    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-guess'))).toBe(true);
    await page.keyboard.type('120');
    await page.keyboard.press('Enter');
    await expect(page.locator('.lock.is-in')).toHaveCount(1);
    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-guess'))).toBe(true);
    await page.keyboard.type('3');
    await page.keyboard.press('Enter');
    await expect(page.locator('.party--reveal')).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.classList.contains('score'))).toBe(true);
    await page.keyboard.press('n');
    await expect(page.locator('.party--guess')).toHaveAttribute('data-round', '2');
  });
});
