import { record, takeNews } from '../celebrate';
import { h } from '../dom';
import { burst, counted, replay } from '../fx';
import { bestLine, bustCard, bustOver, bustPassesLeft, bustPuzzle, bustScore, bustTier, bustTotal, isBust, newBust, passCard, saveBust, stopBust, takeCard, type BustSaved } from '../modes/bust';
import { dayShown } from '../modes/daily';
import { dailyChallengeUrl } from '../router';
import { LEAGUE_INFO, statInfo } from '../shared/catalog';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { formatNumber, formatUnits } from '../shared/format';
import { BUST_PASSES, bestBust, type BustSet, type StatCard } from '../shared/games';
import { bustShareText, taggedShare } from '../share';
import { pickTag, pickedId, type Pick } from '../shared/picks';
import { pickBar } from '../views/pick';
import { icon, mark } from '../sprites';
import { store } from '../store';
import { lineupLink, newsBanner, shareBox, sourceLine, tierBadge, topBar } from '../views/common';
import { dailyShelf } from '../views/daily';
import { showName } from '../views/round';
import type { Screen, Stage } from './types';

function seasonOf(card: StatCard): string {
  return card.note ? `${card.seasonLabel} (${card.note})` : card.seasonLabel;
}

/** A target and eight cards, played like blackjack: hit, pass, and stand before you go over. */
export function openBust(stage: Stage, set: BustSet, from: string, day: string, pick: Pick, focus: boolean): Screen {
  // Nothing else on the site is tied to a day's puzzles any more, so nothing has to step aside.
  const shown = dayShown(null);
  /** Results and progress are kept per pick: each pick is its own puzzle. */
  const id = pickedId('bust', pick);
  const tag = pickTag(pick);
  const puzzle = bustPuzzle(set, day, from, shown);
  const game = newBust(day, puzzle, store.state<BustSaved>(day, id));
  const stat = statInfo(puzzle.league, puzzle.stat);
  const league = LEAGUE_INFO[puzzle.league].name;
  const title = `Bust${tag ? ` (${tag})` : ''}, ${formatDayShort(day)}`;
  const where = `Bust${tag ? ` · ${tag}` : ''}, ${formatDayCompact(day)}`;
  const target = formatNumber(puzzle.target);
  /** The total before the latest move, so the meter can grow from it. Null when nothing just happened. */
  let before: number | null = null;
  /** True while the view for the latest take or pass is being drawn. */
  let moved = false;

  function keep(): void {
    store.saveState(day, id, saveBust(game));
    if (bustOver(game)) record(day, id, bustScore(game), puzzle.target, stage.today);
  }

  function after(card: StatCard, took: boolean): void {
    keep();
    const over = bustOver(game);
    before = took ? bustTotal(game) - card.value : null;
    moved = true;
    draw(over);
    const total = formatNumber(bustTotal(game));
    if (isBust(game)) {
      stage.announce(`Bust. ${card.name} had ${formatNumber(card.value)}, taking your hand to ${total}, over ${target}.`);
      replay(stage.root.querySelector('.sheet'), 'is-shaking');
    } else if (took) {
      stage.announce(`${card.name} had ${formatNumber(card.value)}. Your hand is ${total} of ${target}.`);
      replay(stage.root.querySelector('.meter'), 'is-bumped');
    } else {
      stage.announce(`You passed on ${card.name}, who had ${formatNumber(card.value)}.`);
    }
    if (over) {
      window.scrollTo(0, 0);
      const score = stage.root.querySelector('.score__number');
      if (score && !isBust(game) && bustTotal(game) === bestBust(puzzle)) burst(score, 22);
    } else {
      stage.root.querySelector<HTMLElement>('[data-take]')?.focus({ preventScroll: true });
    }
  }

  function take(): void {
    const card = bustCard(game);
    if (card && takeCard(game)) after(card, true);
  }

  function pass(): void {
    const card = bustCard(game);
    if (card && passCard(game)) after(card, false);
  }

  function stop(): void {
    if (!stopBust(game)) return;
    keep();
    draw(true);
    stage.announce(`You stood on ${formatNumber(bustTotal(game))} of ${target}.`);
    window.scrollTo(0, 0);
  }

  function share(total: number): string {
    return `${Math.min(100, Math.round((total / puzzle.target) * 100))}%`;
  }

  function meter(): HTMLElement {
    const total = bustTotal(game);
    const from = before ?? total;
    const fill = h('span', { class: `meter__fill${isBust(game) ? ' is-over' : ''}` });
    // Set through the CSSOM so a strict style policy allows it. The bar starts where it was and grows to the new total.
    fill.style.setProperty('--fill', share(from));
    if (from !== total) window.requestAnimationFrame(() => window.requestAnimationFrame(() => fill.style.setProperty('--fill', share(total))));
    const left = puzzle.target - total;
    return h(
      'div',
      { class: 'meter', 'data-total': total, 'data-target': puzzle.target },
      h(
        'div',
        { class: 'meter__row' },
        h('p', { class: 'meter__side' }, h('span', { class: 'meter__label' }, 'Your hand'), h('strong', { class: 'meter__total' }, from === total ? formatNumber(total) : counted(total, from))),
        h('p', { class: 'meter__side meter__side--target' }, h('span', { class: 'meter__label' }, 'Target'), h('strong', { class: 'meter__goal' }, target)),
      ),
      h('div', { class: 'meter__bar', 'aria-hidden': 'true' }, fill),
      h('p', { class: 'meter__text' }, left === 0 ? `Right on ${target}.` : left > 0 ? `${formatUnits(left, stat)} to go.` : `${formatUnits(-left, stat)} over.`),
    );
  }

  /** Every card already dealt with, oldest first, face up: the hand, with the passed cards turned aside. */
  function log(): HTMLElement | null {
    if (game.moves.length === 0) return null;
    const justMoved = moved;
    return h(
      'div',
      { class: 'hand' },
      h('h2', { class: 'hand__title' }, 'Your hand'),
      h(
        'ol',
        { class: 'log', 'aria-label': 'Cards so far' },
        ...game.moves.map((move, at) => {
          const card = puzzle.cards[at] as StatCard;
          return h(
            'li',
            { class: `log__row log__row--${move} pcard pcard--mini${at === game.moves.length - 1 && justMoved ? ' is-new' : ''}` },
            h('span', { class: 'log__value' }, move === 'take' ? `+${formatNumber(card.value)}` : formatNumber(card.value)),
            h('span', { class: 'log__name' }, showName(card.name)),
            h('span', { class: 'log__season' }, seasonOf(card)),
            move === 'pass' ? h('span', { class: 'log__tag' }, 'Passed') : null,
          );
        }),
      ),
    );
  }

  function playing(): HTMLElement {
    const card = bustCard(game) as StatCard;
    const passes = bustPassesLeft(game);
    const total = bustTotal(game);
    const left = puzzle.cards.length - game.moves.length - 1;
    return h(
      'section',
      { class: 'bust', 'data-mode': 'bust', 'data-day': day, 'data-card': game.moves.length + 1, 'data-total': total },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('bust', day, pick),
      h('div', { class: 'hud' }, h('p', { class: 'hud__count' }, icon('card', { scale: 2 }), 'Card ', h('strong', { class: 'hud__number' }, String(game.moves.length + 1)), ` of ${puzzle.cards.length}`), h('p', { class: 'hud__note' }, passes === 1 ? '1 pass left' : `${passes} passes left`)),
      h(
        'article',
        { class: 'sheet sheet--bust' },
        h('p', { class: 'sheet__context' }, `${league} regular seasons, ${stat.name}`),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, `Reach ${target} without going over`),
        game.moves.length === 0 ? h('p', { class: 'sheet__hint' }, `Each card is one player’s ${stat.name} in one season, and its number stays face down until you play it. Hit to add it to your hand, or pass. You get ${BUST_PASSES} passes, and you can stand whenever you like.`) : null,
        stat.explain && game.moves.length === 0 ? h('p', { class: 'sheet__explain' }, stat.explain) : null,
        meter(),
        h(
          'div',
          { class: 'deal' },
          h(
            'div',
            { class: 'dealt pcard', 'data-card': game.moves.length + 1 },
            h('span', { class: 'pcard__corner', 'aria-hidden': 'true' }, '?'),
            h('p', { class: 'dealt__label' }, 'The next card'),
            h('p', { class: 'dealt__name' }, showName(card.name)),
            h('p', { class: 'dealt__season' }, seasonOf(card)),
            h('p', { class: 'dealt__hidden' }, `? ${stat.name}`),
            h('span', { class: 'pcard__corner pcard__corner--foot', 'aria-hidden': 'true' }, '?'),
          ),
          h('p', { class: 'deal__left' }, left === 0 ? 'The last card in the deck' : `${left} more in the deck`),
        ),
        h(
          'div',
          { class: 'bust__actions' },
          h('button', { class: 'button button--primary', type: 'button', 'data-take': true, onclick: take }, 'Hit'),
          h('button', { class: 'button button--quiet', type: 'button', 'data-pass': true, ...(passes > 0 ? {} : { disabled: true }), onclick: pass }, passes > 0 ? `Pass (${passes} left)` : 'No passes left'),
          h('button', { class: 'button button--quiet', type: 'button', 'data-stop': true, onclick: stop }, `Stand on ${formatNumber(total)}`),
        ),
        log(),
      ),
      h('p', { class: 'keys' }, 'Keyboard: 1 hits, 2 passes, 3 stands.'),
    );
  }

  function finished(): HTMLElement {
    const bust = isBust(game);
    const total = bustTotal(game);
    const best = bestBust(puzzle);
    const short = puzzle.target - total;
    const taken = game.moves.filter((move) => move === 'take').length;
    const line = bestLine(puzzle).map((index) => puzzle.cards[index] as StatCard);
    const unseen = puzzle.cards.slice(game.moves.length);
    const text = bustShareText(day, formatNumber(total), target, taken, bust, dailyChallengeUrl(stage.app.pageUrl(), 'bust', day, pick));
    const perfect = !bust && total === best;
    return h(
      'section',
      { class: 'result result--bust', 'data-mode': 'bust', 'data-day': day, 'data-score': bustScore(game), 'data-bust': String(bust) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('bust', day, pick),
      h(
        'article',
        { class: 'sheet sheet--result sheet--bust' },
        perfect ? h('div', { class: 'prize' }, icon('trophy', { scale: 4 })) : null,
        h('p', { class: `verdict verdict--${bust ? 'miss' : 'hit'}` }, h('span', { class: 'verdict__mark' }, mark(bust ? 'cross' : 'check', 3)), h('span', { class: 'verdict__text' }, bust ? 'Bust' : perfect ? 'Blackjack' : 'You stood')),
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__number score__number--small' }, `${formatNumber(total)} of ${target}`)),
        tierBadge(bustTier(game)),
        newsBanner(takeNews(day, id), { best: false }),
        h('p', { class: 'score__line' }, bust ? `${formatUnits(total - puzzle.target, stat)} over. A bust scores nothing.` : perfect ? 'Right on the number, not one to spare.' : `${formatUnits(short, stat)} short.`),
        meter(),
        log(),
        unseen.length > 0
          ? h(
              'div',
              { class: 'truth' },
              h('h2', { class: 'sheet__sub' }, 'Still in the deck'),
              h('ol', { class: 'truth__list' }, ...unseen.map((card) => h('li', {}, h('span', { class: 'truth__name' }, showName(card.name), ` ${seasonOf(card)}`), h('span', { class: 'truth__value' }, formatNumber(card.value))))),
            )
          : null,
        perfect
          ? null
          : h(
              'p',
              { class: 'note bust__best' },
              showName(`A perfect game: ${line.map((card) => `${card.name} (${formatNumber(card.value)})`).join(' + ')} = ${formatNumber(best)}.`),
            ),
        sourceLine(set.sources[puzzle.source]),
        shareBox(taggedShare(text, tag)),
      ),
      dailyShelf(day, stage.today, 'bust'),
    );
  }

  function draw(withFocus: boolean): void {
    if (bustOver(game)) stage.show(finished(), `Result, ${title}`, withFocus);
    else stage.show(playing(), title, withFocus);
    before = null;
    moved = false;
  }

  if (bustOver(game)) keep();
  draw(focus);

  return {
    onKey(event) {
      if (bustOver(game)) return false;
      if (event.key === '1') take();
      else if (event.key === '2') pass();
      else if (event.key === '3') stop();
      else return false;
      return true;
    },
  };
}

