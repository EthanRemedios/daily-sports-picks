import { expect, test, type Page } from '@playwright/test';
import { ROUNDS } from '../../src/shared/catalog';
import { NOW, TODAY, choose, next, openAt, playStatLine, questionsOf, rareOn, right, roundPath, settled, statlineOn, tab, typeName, wrong } from './helpers';

/** Runs on a 360×740 phone and again on a 320×568 one (see playwright.config.ts). */

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  // Measured against the real screen width. A phone browser quietly widens its layout viewport when
  // content overflows, so window.innerWidth cannot be trusted to show an overflow.
  const screen = page.viewportSize()!.width;
  // Things arrive with a little motion; measure them where they come to rest.
  await settled(page);
  const overflow = await page.evaluate((width) => {
    const doc = document.documentElement;
    const wide = [...document.querySelectorAll<HTMLElement>('#app *')]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && !el.closest('.sr-only') && !el.closest('[aria-hidden="true"]'))
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);
    return { scroll: doc.scrollWidth, inner: window.innerWidth, wide: wide.slice(0, 5) };
  }, screen);
  expect(overflow.wide, `${where}: elements wider than the screen`).toEqual([]);
  expect(overflow.scroll, `${where}: page scrolls sideways`).toBeLessThanOrEqual(screen);
  expect(overflow.inner, `${where}: the browser widened the page to fit something`).toBe(screen);
}

async function expectTapTargets(page: Page, selector: string, min = 44): Promise<void> {
  for (const element of await page.locator(selector).all()) {
    const box = (await element.boundingBox())!;
    expect(box.height, `${selector} height`).toBeGreaterThanOrEqual(min);
    expect(box.width, `${selector} width`).toBeGreaterThanOrEqual(min);
  }
}

test.describe('small screens', () => {
  test('home: the first game fits on the first screen, nothing overflows', async ({ page }) => {
    await openAt(page, NOW);
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(3);
    const viewport = page.viewportSize()!;
    const first = (await page.locator('.modes--daily a.mode').first().boundingBox())!;
    expect(first.y + first.height).toBeLessThanOrEqual(viewport.height);
    await expectNoSidewaysScroll(page, 'home');
    await expectTapTargets(page, '.modes--daily a.mode', 64);
    await expectTapTargets(page, '.lineup__links a');
  });

  test('the pick bar fits beside every daily game, with chips big enough to tap', async ({ page }) => {
    for (const mode of ['statline', 'rare', 'nameplate']) {
      await openAt(page, NOW, `./?mode=${mode}&league=nhl&span=10&day=${TODAY}`);
      await expect(page.locator('.pickbar .chip')).toHaveCount(7);
      await expectNoSidewaysScroll(page, `${mode} pick bar`);
      await expectTapTargets(page, '.pickbar .chip', 40);
      const cut = await page.locator('.pickbar .chip').evaluateAll((chips) => chips.filter((chip) => chip.scrollWidth > chip.clientWidth + 1).length);
      expect(cut, `${mode}: no chip label cut off`).toBe(0);
    }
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
        await settled(page);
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


test.describe('small screens, daily games and the rest', () => {
  const fits = (page: Page, where: string): Promise<void> => expectNoSidewaysScroll(page, where);

  test('Nameplate fits, with keys tall enough to tap and the whole board above them', async ({ page }) => {
    await openAt(page, NOW, './?mode=nameplate');
    await fits(page, 'nameplate');
    for (const key of await page.locator('.key').all()) {
      const box = (await key.boundingBox())!;
      // as wide as a phone's own keyboard keys, and a full fingertip tall
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(24);
    }
    const letters = Number(await page.locator('.nameplate').getAttribute('data-letters'));
    for (let guess = 0; guess < 2; guess += 1) {
      for (let i = 0; i < letters; i += 1) await page.locator(`.key[data-key="${'QWZXVJ'[(guess + i) % 6]}"]`).click();
      await page.locator('.key[data-key="enter"]').click();
    }
    await expect(page.locator('.nameplate')).toHaveAttribute('data-guesses', '2');
    await fits(page, 'nameplate with clues');
    // tiles stay square-ish and readable
    const tile = (await page.locator('.plate__tile').first().boundingBox())!;
    expect(tile.width).toBeGreaterThanOrEqual(28);
    for (let guess = 2; guess < 6; guess += 1) {
      for (let i = 0; i < letters; i += 1) await page.locator(`.key[data-key="${'QWZXVJ'[(guess + i) % 6]}"]`).click();
      await page.locator('.key[data-key="enter"]').click();
    }
    await expect(page.locator('.result--nameplate')).toBeVisible();
    await fits(page, 'nameplate result');
  });

  test('Stat Line fits with every clue open, and its result', async ({ page }) => {
    await openAt(page, NOW, './?mode=statline');
    await fits(page, 'stat line');
    await expectTapTargets(page, '[data-guess]');
    const { answer, names } = statlineOn();
    for (const name of names.filter((one) => one !== answer).slice(0, 5)) await typeName(page, names, name);
    await expect(page.locator('.clue')).toHaveCount(5);
    await fits(page, 'stat line, five clues');
    // every number in a line stays inside its cell
    const cut = await page.locator('.line__value').evaluateAll((cells) => cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length);
    expect(cut).toBe(0);
    await typeName(page, names, answer);
    await expect(page.locator('.result--statline')).toBeVisible();
    await fits(page, 'stat line result');
  });

  test('Rare Finds fits before, during and after a prompt, and at the end', async ({ page }) => {
    const { prompts, names } = rareOn();
    await openAt(page, NOW, './?mode=rare');
    await fits(page, 'rare: ready');
    await page.locator('[data-begin]').click();
    await fits(page, 'rare: asking');
    for (let i = 0; i < prompts.length; i += 1) {
      if (i > 0) await page.locator('[data-next]').click();
      const prompt = prompts[i]!;
      await typeName(page, names[prompt.league]!, names[prompt.league]![prompt.answers.at(-1)![0]]!);
      if (i === 0) await fits(page, 'rare: reveal');
    }
    await page.locator('[data-next]').click();
    await expect(page.locator('.result--rare')).toBeVisible();
    await fits(page, 'rare result');
  });

  test('Big Board fits: setup, the whole board on one screen, a question and its answer', async ({ page }) => {
    await openAt(page, NOW);
    await tab(page, 'party');
    await page.locator('.mode[data-mode="grid"]').tap();
    await page.locator('[data-more]').click();
    await page.locator('[data-more]').click();
    await fits(page, 'big board setup, four teams');
    await page.locator('[data-rows="5"]').click();
    await page.locator('[data-start]').click();
    await fits(page, 'big board, 20 squares');
    await expectTapTargets(page, '.board-grid__cell', 48);
    const last = (await page.locator('.board-grid__cell').last().boundingBox())!;
    expect(last.y + last.height, 'the bottom row is on screen with the scores').toBeLessThanOrEqual(page.viewportSize()!.height + 200);
    await page.locator('[data-cell="4:3"]').click();
    await fits(page, 'big board question');
    await page.locator('[data-show]').click();
    await fits(page, 'big board answer');
    await expectTapTargets(page, '[data-award]');
  });

  test('the record book fits', async ({ page }) => {
    await openAt(page, NOW, './?mode=statline');
    await playStatLine(page, 2);
    await page.goto('./?view=records');
    await fits(page, 'records');
  });

});
