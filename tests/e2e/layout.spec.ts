import { expect, test, type Page } from '@playwright/test';
import { ROUNDS } from '../../src/shared/catalog';
import { PACKS, packForDay } from '../../src/shared/packs';
import { NOW, TODAY, choose, index, next, openAt, questionsOf, right, roundPath, settled, tab, wrong } from './helpers';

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
    await expect(page.locator('.modes--daily a.mode')).toHaveCount(6);
    const viewport = page.viewportSize()!;
    const first = (await page.locator('.modes--daily a.mode').first().boundingBox())!;
    expect(first.y + first.height).toBeLessThanOrEqual(viewport.height);
    await expectNoSidewaysScroll(page, 'home');
    await expectTapTargets(page, '.modes--daily a.mode', 64);
    await expectTapTargets(page, '.lineup__links a');
  });

  test('the pick bar fits beside every daily game, with chips big enough to tap', async ({ page }) => {
    for (const mode of ['cuts', 'squads', 'rank', 'bust', 'nameplate']) {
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

test.describe('small screens, arcade', () => {
  test('the arcade shelf and every Sudden Death and Blitz screen fit', async ({ page }) => {
    await openAt(page, NOW);
    await expectTapTargets(page, '.tab', 44);
    for (const id of ['party', 'arcade', 'daily'] as const) {
      await tab(page, id);
      await expectNoSidewaysScroll(page, `lineup, ${id} tab`);
      await expectTapTargets(page, `[data-panel="${id}"] .mode`, 64);
    }
    // names never break in the middle of a word
    for (const name of await page.locator('.mode__name').all()) {
      const lines = await name.evaluate((el) => Math.round(el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight)));
      const words = ((await name.textContent()) ?? '').trim().split(/\s+/).length;
      expect(lines, await name.textContent() ?? '').toBeLessThanOrEqual(words);
    }

    await page.goto('./?mode=streak');
    await expect(page.locator('.round--streak')).toBeVisible();
    await expectNoSidewaysScroll(page, 'sudden death question');
    await expectTapTargets(page, '.choice', 48);
    await page.locator('.choice').first().click();
    await page.waitForTimeout(700);
    await expectNoSidewaysScroll(page, 'sudden death reveal');
    await next(page);
    if (await page.locator('.result--streak').count()) await expectNoSidewaysScroll(page, 'sudden death result');

    await page.goto('./?mode=blitz');
    await expectNoSidewaysScroll(page, 'blitz intro');
    await expectTapTargets(page, '.chip', 44);
    await expectTapTargets(page, '[data-start]', 48);
    await page.locator('[data-start]').click();
    await expectNoSidewaysScroll(page, 'blitz question');
    await expectTapTargets(page, '.choice', 48);
    // the clock, the question and both answers are on the first screen
    const viewport = page.viewportSize()!;
    const lastChoice = (await page.locator('.choice').last().boundingBox())!;
    expect(lastChoice.y + lastChoice.height).toBeLessThanOrEqual(viewport.height);
    await page.locator('.choice').first().click();
    await expectNoSidewaysScroll(page, 'blitz answer');
    await page.clock.runFor(61_000);
    await expect(page.locator('.result--blitz')).toBeVisible();
    await page.locator('.review summary').click();
    await expectNoSidewaysScroll(page, 'blitz result');
  });

  test('Mystery Player and Imposter fit, with every control big enough to tap', async ({ page }) => {
    await openAt(page, NOW, './?mode=mystery');
    await expectNoSidewaysScroll(page, 'mystery picker');
    await expectTapTargets(page, '.mystery--pick .tile', 64);
    for (const league of ['nhl', 'nba', 'nfl']) {
      await page.goto(`./?mode=mystery&league=${league}`);
      await expect(page.locator('.sheet--mystery')).toBeVisible();
      await expectTapTargets(page, '.clue__ask', 44);
      // each answer replaces its button, so always take the first one still closed
      while ((await page.locator('[data-clue]').count()) > 0) await page.locator('[data-clue]').first().click();
      await expectNoSidewaysScroll(page, `mystery ${league}, every clue open`);
      await page.locator('[data-guess]').fill('ar');
      await expectTapTargets(page, '.suggest__name', 44);
      await expectTapTargets(page, '.guess__input', 44);
      await expectNoSidewaysScroll(page, `mystery ${league}, suggestions`);
      await page.locator('[data-giveup]').click();
      await expect(page.locator('.result--mystery')).toBeVisible();
      await expectNoSidewaysScroll(page, `mystery ${league} result`);
    }

    await page.goto('./?mode=imposter');
    for (let i = 0; i < 2; i += 1) await page.locator('[data-more]').click();
    // the longest names allowed
    for (let seat = 0; seat < 6; seat += 1) await page.locator(`[data-name="${seat}"]`).fill('WWWWWWWWWWWW');
    await page.locator('[data-imposters="2"]').click();
    await expectNoSidewaysScroll(page, 'imposter setup');
    await expectTapTargets(page, '.stepper__button', 44);
    await expectTapTargets(page, '.chip', 44);
    await expectTapTargets(page, '[data-name]', 44);
    await page.locator('[data-deal]').click();
    await expectNoSidewaysScroll(page, 'imposter pass');
    await expectTapTargets(page, '.seat', 48);
    for (let seat = 0; seat < 6; seat += 1) {
      // lower names need a scroll on a short screen; the card follows, so it can still be read
      await page.locator(`.seat[data-seat="${seat}"]`).scrollIntoViewIfNeeded();
      const box = (await page.locator(`.seat[data-seat="${seat}"]`).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.clock.runFor(400);
      await expect(page.locator('[data-card]')).toHaveAttribute('data-open', 'true');
      if (seat === 0) await expectNoSidewaysScroll(page, 'imposter card open');
      // the card being read is on screen together with the name being held
      const card = (await page.locator('[data-card]').boundingBox())!;
      expect(card.y, `card top while seat ${seat} is held`).toBeGreaterThanOrEqual(0);
      expect(card.y + card.height, `card bottom while seat ${seat} is held`).toBeLessThanOrEqual(page.viewportSize()!.height);
      expect(card.y + card.height, `card clears the name being held (seat ${seat})`).toBeLessThanOrEqual(box.y + 1);
      await page.mouse.up();
    }
    await page.locator('[data-ready]').click();
    await expectNoSidewaysScroll(page, 'imposter talk');
    await expectTapTargets(page, '.seat--vote', 48);
    await page.locator('[data-vote="0"]').click();
    await page.locator('[data-vote="1"]').click();
    await page.locator('[data-reveal]').click();
    await expectNoSidewaysScroll(page, 'imposter reveal');
  });
});

test.describe('small screens, daily games and the rest', () => {
  const fits = (page: Page, where: string): Promise<void> => expectNoSidewaysScroll(page, where);

  test('Deep Cuts, Squads, Blind Rank and Bust fit in every state', async ({ page }) => {
    await openAt(page, NOW, './?mode=cuts');
    await fits(page, 'cuts question');
    await expectTapTargets(page, '[data-guess]', 44);
    await expectTapTargets(page, '[data-pass]', 44);
    await page.locator('[data-guess]').fill('an');
    await expectTapTargets(page, '.suggest__name', 44);
    await fits(page, 'cuts suggestions');
    await page.locator('.suggest__name').first().click();
    await fits(page, 'cuts board');
    // every row of the board shows a name, a total and its points without clipping
    const clipped = await page.locator('.board__row').evaluateAll((rows) => rows.filter((row) => row.scrollWidth > row.clientWidth + 1).length);
    expect(clipped).toBe(0);
    for (let board = 0; board < 2; board += 1) {
      await page.locator('[data-next]').click();
      await page.locator('[data-pass]').click();
    }
    await page.locator('[data-next]').click();
    await expect(page.locator('.result--cuts')).toBeVisible();
    await fits(page, 'cuts result');

    await page.goto('./?mode=squads');
    await expect(page.locator('.grid__tile')).toHaveCount(16);
    await fits(page, 'squads grid');
    await expectTapTargets(page, '.grid__tile', 44);
    await expectTapTargets(page, '.squads__actions .button', 44);
    // no name is cut off inside its tile
    const cut = await page.locator('.grid__tile').evaluateAll((tiles) => tiles.filter((tile) => tile.scrollWidth > tile.clientWidth + 1 || tile.scrollHeight > tile.clientHeight + 1).length);
    expect(cut).toBe(0);
    for (let miss = 0; miss < 4; miss += 1) {
      // any four in a row of the grid, then the next four: wrong guesses until the grid is over, or a lucky group
      if (await page.locator('.result--squads').count()) break;
      await page.locator('[data-clear]').click({ force: true });
      const tiles = page.locator('.grid__tile');
      for (const at of [0, 1, 2, 3 + miss]) await tiles.nth(at).click();
      await page.locator('[data-submit]').click();
      await fits(page, `squads after guess ${miss + 1}`);
    }

    await page.goto('./?mode=rank');
    await fits(page, 'rank dealing');
    // the keyboard hint is for keyboards, not for phones
    await expect(page.locator('.keys')).toBeHidden();
    await expectTapTargets(page, '.slot--open', 44);
    for (let slot = 1; slot <= 5; slot += 1) await page.locator(`.slot--open[data-slot="${slot}"]`).click();
    await expect(page.locator('.result--rank')).toBeVisible();
    await fits(page, 'rank result');

    await page.goto('./?mode=bust');
    await fits(page, 'bust dealing');
    await expectTapTargets(page, '.bust__actions .button', 48);
    await page.locator('[data-take]').click();
    await page.locator('[data-pass]').click();
    await fits(page, 'bust with a log');
    await page.locator('[data-stop]').click();
    await expect(page.locator('.result--bust')).toBeVisible();
    await fits(page, 'bust result');
  });

  test('every weekday’s special leads the shelf, and no game name runs out of its card', async ({ page }) => {
    const start = index.days.indexOf(TODAY);
    const week = index.days.slice(start, start + 7);
    expect(week).toHaveLength(7);
    const seen = new Set<string>();
    await openAt(page, NOW);
    for (const day of week) {
      await page.clock.setSystemTime(new Date(`${day}T15:00:00Z`));
      await page.goto('./');
      await expect(page.locator('.lineup')).toHaveAttribute('data-day', day);
      const special = page.locator('.modes--daily .mode').first();
      await expect(special).toHaveAttribute('data-mode', 'special');
      await expect(special.locator('.mode__name')).toHaveText(packForDay(day).name);
      seen.add(packForDay(day).id);
      await fits(page, `home on ${day}`);
      // the special spans the shelf; the other cards share it two by two
      const shelf = (await page.locator('.modes--daily').boundingBox())!;
      const card = (await special.boundingBox())!;
      expect(card.width).toBeGreaterThan(shelf.width * 0.9);
      for (const id of ['arcade', 'party', 'daily'] as const) await tab(page, id), await fits(page, `${id} tab on ${day}`);
      const overflowing = await page.locator('.mode').evaluateAll((cards) =>
        cards
          // hidden tabs are checked on their own days above; measure what is drawn
          .filter((element) => (element as HTMLElement).offsetParent !== null)
          .filter((element) => {
            const name = element.querySelector<HTMLElement>('.mode__name')!;
            const range = document.createRange();
            range.selectNodeContents(name);
            // the drawn text, not the box it was given
            return range.getBoundingClientRect().right > element.getBoundingClientRect().right - 4 || name.scrollWidth > name.clientWidth + 1;
          })
          .map((element) => element.textContent),
      );
      expect(overflowing, `card names on ${day}`).toEqual([]);
    }
    expect(seen.size).toBe(PACKS.length);
  });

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

  test('the special, the packs, Closest Wins and the record book fit', async ({ page }) => {
    await openAt(page, NOW, './?mode=special');
    await fits(page, 'special question');
    for (let i = 0; i < 5; i += 1) {
      await page.locator('.choice').first().click();
      await expect(page.locator('.reveal')).toBeVisible();
      if (i === 0) await fits(page, 'special reveal');
      await next(page);
    }
    await expect(page.locator('.result--quiz')).toBeVisible();
    await fits(page, 'special result');
    await expectTapTargets(page, '.result--quiz .button', 48);

    await page.goto('./?view=packs');
    await fits(page, 'packs');
    await expectTapTargets(page, '.packcard', 64);
    // the weekday tag never runs into the name
    for (const card of await page.locator('.packcard').all()) {
      const name = (await card.locator('.packcard__name').boundingBox())!;
      const tag = (await card.locator('.packcard__day').boundingBox())!;
      const text = await card.locator('.packcard__name').evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().right;
      });
      expect(text, 'pack name ends before its weekday tag').toBeLessThanOrEqual(tag.x + 1);
      expect(name.y).toBeGreaterThanOrEqual(0);
    }
    await page.locator('.packcard').first().tap();
    await fits(page, 'pack page');
    await expectTapTargets(page, '.setrow', 48);

    await page.goto('./?mode=closest');
    for (let i = 0; i < 4; i += 1) await page.locator('[data-more]').click();
    for (let seat = 0; seat < 6; seat += 1) await page.locator(`[data-name="${seat}"]`).fill('WWWWWWWWWWWW');
    await fits(page, 'closest setup');
    await expectTapTargets(page, '.chip', 44);
    await expectTapTargets(page, '.stepper__button', 44);
    await page.locator('[data-start]').click();
    await fits(page, 'closest guess');
    await expectTapTargets(page, '[data-guess]', 48);
    await expectTapTargets(page, '[data-lock]', 48);
    for (let seat = 0; seat < 6; seat += 1) {
      await page.locator('[data-guess]').fill(String(99_999 - seat));
      await page.locator('[data-lock]').click();
    }
    await expect(page.locator('.party--reveal')).toBeVisible();
    await fits(page, 'closest reveal, six long names and five-digit guesses');
    await page.locator('[data-next]').click();
    await fits(page, 'closest second round');

    await page.goto('./?view=records');
    await fits(page, 'records');
    await expectTapTargets(page, '[data-erase]', 44);
    await page.locator('[data-erase]').click();
    await fits(page, 'records, erase confirmation');
    await expectTapTargets(page, '.erase__buttons .button', 44);
  });
});
