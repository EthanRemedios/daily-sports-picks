import { expect, test } from '@playwright/test';
import { formatDayShort } from '../../src/shared/dates';
import { ALL_RIGHT, ALL_WRONG, MIXED_PICKS, NOW, TODAY, openAt, playRound, questionsOf, roundPath, shareScore, shareSquares } from './helpers';

/** League, date, one square per question and the score, then the exact challenge link. */
function expectedText(baseURL: string, round: string, name: string, picks: readonly boolean[]): string {
  return [`Daily Sports Picks: ${name}`, formatDayShort(TODAY), `${shareSquares(picks)} ${shareScore(picks)}`, `${baseURL}?day=${TODAY}&round=${round}`].join('\n');
}

test.describe('sharing a result', () => {
  test('copy fallback: without a native share sheet, the result is copied to the clipboard', async ({ page, context, baseURL }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      // Desktop browsers and many in-app browsers have no share sheet.
      Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true });
    });
    await openAt(page, NOW, roundPath(TODAY, 'nba'));
    await playRound(page, questionsOf(TODAY, 'nba'), MIXED_PICKS);

    await expect(page.locator('[data-share="native"]')).toHaveCount(0);
    const copy = page.getByRole('button', { name: 'Copy result' });
    await copy.tap();
    await expect(page.locator('.share__status')).toHaveText('Copied. Paste it into your group chat.');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    // league, date, spoiler-free squares, and the exact challenge link
    expect(copied).toBe(expectedText(baseURL!, 'nba', 'NBA', MIXED_PICKS));
    expect(copied).toContain('🟩⬛🟩🟩⬛ 3/5');
    expect(copied).not.toMatch(/points|assists|threes/);
    await expect(page.locator('.share__manual')).toBeHidden();
  });

  test('native share: the share sheet gets the same text', async ({ page, baseURL }) => {
    await page.addInitScript(() => {
      const shared: unknown[] = [];
      (window as unknown as { __shared: unknown[] }).__shared = shared;
      Object.defineProperty(Navigator.prototype, 'share', {
        configurable: true,
        value: async (data: unknown) => {
          shared.push(data);
        },
      });
    });
    await openAt(page, NOW, roundPath(TODAY, 'mixed'));
    const picks = [false, true, true, false, true];
    await playRound(page, questionsOf(TODAY, 'mixed'), picks);

    const share = page.getByRole('button', { name: 'Share result' });
    await expect(share).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy result' })).toBeVisible();
    await share.tap();
    await expect(page.locator('.share__status')).toHaveText('Shared.');
    const shared = await page.evaluate(() => (window as unknown as { __shared: Array<{ text: string }> }).__shared);
    expect(shared).toEqual([{ text: expectedText(baseURL!, 'mixed', 'Mixed', picks) }]);
  });

  test('closing the share sheet is not an error and copies nothing', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'share', {
        configurable: true,
        value: () => Promise.reject(new DOMException('The person closed the sheet', 'AbortError')),
      });
    });
    await openAt(page, NOW, roundPath(TODAY, 'nhl'));
    await page.evaluate(() => navigator.clipboard.writeText('untouched'));
    await playRound(page, questionsOf(TODAY, 'nhl'), ALL_RIGHT);
    await page.getByRole('button', { name: 'Share result' }).tap();
    await expect(page.locator('.share__status')).toHaveText('');
    await expect(page.locator('.share__manual')).toBeHidden();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('untouched');
  });

  test('a share sheet that fails falls back to copying', async ({ page, context, baseURL }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'share', {
        configurable: true,
        value: () => Promise.reject(new DOMException('Not allowed here', 'NotAllowedError')),
      });
    });
    await openAt(page, NOW, roundPath(TODAY, 'nfl'));
    await playRound(page, questionsOf(TODAY, 'nfl'), ALL_WRONG);
    await page.getByRole('button', { name: 'Share result' }).tap();
    await expect(page.locator('.share__status')).toHaveText('Copied. Paste it into your group chat.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expectedText(baseURL!, 'nfl', 'NFL', ALL_WRONG));
  });

  test('with no share sheet and no clipboard, the text is shown selected, ready to copy by hand', async ({ page, baseURL }) => {
    await page.addInitScript(() => {
      // What a page served over plain http, or an old in-app browser, looks like.
      Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true });
      Object.defineProperty(Navigator.prototype, 'clipboard', { value: undefined, configurable: true });
      document.execCommand = () => false;
    });
    await openAt(page, NOW, roundPath(TODAY, 'nba'));
    const picks = [true, true, false, true, true];
    await playRound(page, questionsOf(TODAY, 'nba'), picks);
    await page.getByRole('button', { name: 'Copy result' }).tap();
    const box = page.locator('.share__text');
    await expect(page.locator('.share__manual')).toBeVisible();
    await expect(page.locator('.share__manual')).toContainText('Select the text and copy it yourself');
    const expected = expectedText(baseURL!, 'nba', 'NBA', picks);
    await expect(box).toHaveValue(expected);
    await expect(box).toBeFocused();
    const selected = await box.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0));
    expect(selected).toBe(expected);
  });

  test('the legacy copy command is used when it works', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true });
      Object.defineProperty(Navigator.prototype, 'clipboard', { value: undefined, configurable: true });
      const calls: string[] = [];
      (window as unknown as { __commands: string[] }).__commands = calls;
      document.execCommand = (command: string) => {
        calls.push(command);
        return true;
      };
    });
    await openAt(page, NOW, roundPath(TODAY, 'nba'));
    await playRound(page, questionsOf(TODAY, 'nba'), ALL_RIGHT);
    await page.getByRole('button', { name: 'Copy result' }).tap();
    await expect(page.locator('.share__status')).toHaveText('Copied. Paste it into your group chat.');
    expect(await page.evaluate(() => (window as unknown as { __commands: string[] }).__commands)).toEqual(['copy']);
    await expect(page.locator('.share__manual')).toBeHidden();
  });
});
