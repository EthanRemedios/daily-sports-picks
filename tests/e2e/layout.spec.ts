import { expect, test, type Page } from '@playwright/test';
import { ROUNDS } from '../../src/shared/catalog';
import { NOW, TODAY, choose, next, openAt, questionsOf, right, roundPath, wrong } from './helpers';

/** Runs on a 360×740 phone and again on a 320×568 one (see playwright.config.ts). */

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    const wide = [...document.querySelectorAll<HTMLElement>('#app *')]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5 && !el.closest('.sr-only') && !el.closest('[aria-hidden="true"]'))
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);
    return { scroll: doc.scrollWidth, inner: window.innerWidth, wide: wide.slice(0, 5) };
  });
  expect(overflow.wide, `${where}: elements wider than the screen`).toEqual([]);
  expect(overflow.scroll, `${where}: page scrolls sideways`).toBeLessThanOrEqual(overflow.inner);
}

async function expectTapTargets(page: Page, selector: string, min = 44): Promise<void> {
  for (const element of await page.locator(selector).all()) {
    const box = (await element.boundingBox())!;
    expect(box.height, `${selector} height`).toBeGreaterThanOrEqual(min);
    expect(box.width, `${selector} width`).toBeGreaterThanOrEqual(min);
  }
}

test.describe('small screens', () => {
  test('home: four play buttons fit on the first screen, nothing overflows', async ({ page }) => {
    await openAt(page, NOW);
    await expect(page.locator('.tiles a.tile')).toHaveCount(4);
    const viewport = page.viewportSize()!;
    const last = (await page.locator('.tiles a.tile').last().boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(viewport.height);
    await expectNoSidewaysScroll(page, 'home');
    await expectTapTargets(page, '.tiles a.tile', 76);
    await expectTapTargets(page, '.lineup__links a');
    // the keyboard hint is for keyboards, not for phones
    await expect(page.locator('.keys')).toBeHidden();
  });

  for (const round of ROUNDS) {
    test(`${round} round: every question, reveal and result fits the screen`, async ({ page }) => {
      const questions = questionsOf(TODAY, round);
      const viewport = page.viewportSize()!;
      await openAt(page, NOW, roundPath(TODAY, round));
      for (const [i, question] of questions.entries()) {
        await expect(page.locator('.round')).toHaveAttribute('data-question', String(i + 1));
        await expectNoSidewaysScroll(page, `${round} question ${i + 1}`);
        await expectTapTargets(page, '.choice', 56);
        // all choices are reachable without scrolling
        for (const choice of await page.locator('.choice').all()) {
          const box = (await choice.boundingBox())!;
          expect(box.y + box.height, `${round} question ${i + 1} choices on screen`).toBeLessThanOrEqual(viewport.height);
        }
        // long names never clip inside their button
        const clipped = await page.locator('.choice__label').evaluateAll((labels) =>
          labels.filter((label) => {
            const parent = (label.closest('.choice') as HTMLElement).getBoundingClientRect();
            const own = label.getBoundingClientRect();
            return own.left < parent.left - 0.5 || own.right > parent.right + 0.5;
          }).length,
        );
        expect(clipped).toBe(0);

        await choose(page, i % 2 === 0 ? right(question) : wrong(question));
        await page.waitForTimeout(700);
        await expectNoSidewaysScroll(page, `${round} reveal ${i + 1}`);
        // the next button is on screen right away, and the verdict is not hidden behind it
        const nextBox = (await page.locator('[data-next]').boundingBox())!;
        expect(nextBox.y + nextBox.height).toBeLessThanOrEqual(viewport.height + 0.5);
        expect(nextBox.y).toBeGreaterThanOrEqual(0);
        expect(nextBox.height).toBeGreaterThanOrEqual(48);
        const source = (await page.locator('.reveal__source').boundingBox())!;
        const actions = (await page.locator('.actions').boundingBox())!;
        expect(source.y + source.height, 'the end of the reveal is above the next button').toBeLessThanOrEqual(actions.y + 1);
        await next(page);
      }
      await expect(page.locator('.result')).toBeVisible();
      await expectNoSidewaysScroll(page, `${round} result`);
      await expectTapTargets(page, '.share .button', 48);
      const share = (await page.locator('.share .button').first().boundingBox())!;
      expect(share.y + share.height, 'share button on the first screen').toBeLessThanOrEqual(viewport.height);
    });
  }

  test('archive and messages fit too', async ({ page }) => {
    await openAt(page, NOW, './?view=archive');
    await expectNoSidewaysScroll(page, 'archive');
    await expectTapTargets(page, '.days__link', 48);
    await page.goto('./?day=nonsense');
    await expectNoSidewaysScroll(page, 'invalid link');
    await page.goto('./#how');
    await expect(page.locator('#how')).toHaveAttribute('open', '');
    await expectNoSidewaysScroll(page, 'how it works');
  });
});
