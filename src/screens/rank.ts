import { record, takeNews } from '../celebrate';
import { h, srOnly } from '../dom';
import { burst, counted } from '../fx';
import { dayShown } from '../modes/daily';
import { newRank, placeRank, rankAnswer, rankCard, rankOver, rankPlaced, rankPuzzle, rankResults, rankScore, saveRank, type RankSaved } from '../modes/rank';
import { roundTier } from '../modes/tiers';
import { dailyChallengeUrl } from '../router';
import { LEAGUE_INFO, statInfo } from '../shared/catalog';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { formatNumber, ordinal } from '../shared/format';
import { RANK_CARDS, type RankSet, type StatCard } from '../shared/games';
import { rankShareText, taggedShare } from '../share';
import { pickTag, pickedId, type Pick } from '../shared/picks';
import { pickBar } from '../views/pick';
import { icon, mark } from '../sprites';
import { store } from '../store';
import { lineupLink, newsBanner, shareBox, sourceLine, squares, tierBadge, topBar } from '../views/common';
import { dailyShelf } from '../views/daily';
import { showName } from '../views/round';
import type { Screen, Stage } from './types';

const SCORE_LINE = ['Nothing in the right slot this time.', 'One in the right slot.', 'Two in the right slot.', 'Three in the right slot.', 'Four right: one swap away.', 'Five for five. A perfect ranking.'];

function seasonOf(card: StatCard): string {
  return card.note ? `${card.seasonLabel} (${card.note})` : card.seasonLabel;
}

/** Five season totals, dealt one at a time. Slot each before you see the next. */
export function openRank(stage: Stage, set: RankSet, from: string, day: string, pick: Pick, focus: boolean): Screen {
  // Nothing else on the site is tied to a day's puzzles any more, so nothing has to step aside.
  const shown = dayShown(null);
  /** Results and progress are kept per pick: each pick is its own puzzle. */
  const id = pickedId('rank', pick);
  const tag = pickTag(pick);
  const puzzle = rankPuzzle(set, day, from, shown);
  const game = newRank(day, puzzle, store.state<RankSaved>(day, id));
  const stat = statInfo(puzzle.league, puzzle.stat);
  const league = LEAGUE_INFO[puzzle.league].name;
  const title = `Blind Rank${tag ? ` (${tag})` : ''}, ${formatDayShort(day)}`;
  const where = `Blind Rank${tag ? ` · ${tag}` : ''}, ${formatDayCompact(day)}`;
  /** The slot filled by the latest move. */
  let fresh = -1;

  function keep(): void {
    store.saveState(day, id, saveRank(game));
    if (rankOver(game)) record(day, id, rankScore(game), RANK_CARDS, stage.today);
  }

  function place(slot: number): void {
    const card = rankCard(game);
    if (!card || !placeRank(game, slot)) return;
    keep();
    fresh = slot;
    if (rankOver(game)) {
      draw(true);
      stage.announce(`All five placed. ${rankScore(game)} of ${RANK_CARDS} in the right slot.`);
      window.scrollTo(0, 0);
      const score = stage.root.querySelector('.score__number');
      if (score && rankScore(game) >= 3) burst(score, 8 + rankScore(game) * 3);
      return;
    }
    draw(false);
    const next = rankCard(game);
    stage.announce(`${card.name} is in ${ordinal(slot + 1)}. Next: ${next?.name}, ${next?.seasonLabel}.`);
    stage.root.querySelector<HTMLElement>('.slot:not(:disabled)')?.focus({ preventScroll: true });
  }

  function slotList(revealed: boolean): HTMLElement {
    const results = revealed ? rankResults(game) : [];
    return h(
      'ol',
      { class: `slots${revealed ? ' is-revealed' : ''}`, 'aria-label': revealed ? 'Your ranking' : 'Slots, first to fifth' },
      ...game.slots.map((cardAt, slot) => {
        const card = cardAt === null ? null : (puzzle.cards[cardAt] as StatCard);
        const rank = h('span', { class: 'slot__rank' }, ordinal(slot + 1));
        if (!card) {
          return h(
            'li',
            {},
            h(
              'button',
              { class: 'slot slot--open', type: 'button', 'data-slot': slot + 1, onclick: () => place(slot) },
              rank,
              h('span', { class: 'slot__name' }, slot === 0 ? 'Put him here: the most' : slot === RANK_CARDS - 1 ? 'Put him here: the fewest' : 'Put him here'),
            ),
          );
        }
        const hit = results[slot];
        return h(
          'li',
          {},
          h(
            'div',
            { class: `slot slot--filled${revealed ? (hit ? ' is-hit' : ' is-miss') : ''}${!revealed && slot === fresh ? ' is-new' : ''}`, 'data-slot': slot + 1, ...(revealed ? { 'data-hit': String(hit) } : {}) },
            rank,
            h('span', { class: 'slot__name' }, showName(card.name), h('span', { class: 'slot__season' }, seasonOf(card))),
            revealed ? h('span', { class: 'slot__value' }, counted(card.value), srOnly(` ${stat.name}`)) : null,
            revealed ? h('span', { class: 'slot__mark' }, mark(hit ? 'check' : 'cross', 2), srOnly(hit ? 'right slot' : 'wrong slot')) : null,
          ),
        );
      }),
    );
  }

  function playing(): HTMLElement {
    const card = rankCard(game) as StatCard;
    const placed = rankPlaced(game);
    return h(
      'section',
      { class: 'rank', 'data-mode': 'rank', 'data-day': day, 'data-placed': placed },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('rank', day, pick),
      h('div', { class: 'hud' }, h('p', { class: 'hud__count' }, icon('podium', { scale: 2 }), 'Card ', h('strong', { class: 'hud__number' }, String(placed + 1)), ` of ${RANK_CARDS}`), h('p', { class: 'hud__note' }, `${league} ${stat.name}`)),
      h(
        'article',
        { class: 'sheet sheet--rank', 'data-surface': puzzle.league },
        h('p', { class: 'sheet__context' }, `${league} regular seasons`),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, `Rank them by ${stat.name}`),
        h('p', { class: 'sheet__hint' }, 'Slot each player before you see the next. First is the most. A player stays where you put him.'),
        stat.explain && placed === 0 ? h('p', { class: 'sheet__explain' }, stat.explain) : null,
        h('div', { class: 'dealt', 'data-card': placed + 1 }, h('p', { class: 'dealt__label' }, 'Now up'), h('p', { class: 'dealt__name' }, showName(card.name)), h('p', { class: 'dealt__season' }, seasonOf(card))),
        slotList(false),
      ),
      h('p', { class: 'keys' }, 'Keyboard: press 1 to 5 to choose a slot.'),
    );
  }

  function finished(): HTMLElement {
    const results = rankResults(game);
    const score = rankScore(game);
    const answer = rankAnswer(puzzle).map((index) => puzzle.cards[index] as StatCard);
    const text = rankShareText(day, results, dailyChallengeUrl(stage.app.pageUrl(), 'rank', day, pick));
    return h(
      'section',
      { class: 'result result--rank', 'data-mode': 'rank', 'data-day': day, 'data-score': score },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('rank', day, pick),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': puzzle.league },
        score === RANK_CARDS ? h('div', { class: 'prize' }, icon('trophy', { scale: 4 })) : null,
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__lead' }, 'You got '), h('span', { class: 'score__number' }, `${score} of ${RANK_CARDS}`)),
        squares(results, RANK_CARDS, 'Your slots, first to fifth'),
        tierBadge(roundTier(score, RANK_CARDS)),
        newsBanner(takeNews(day, id)),
        h('p', { class: 'score__line' }, SCORE_LINE[score] ?? ''),
        h('h2', { class: 'sheet__sub' }, `Your ranking, by ${stat.name}`),
        slotList(true),
        score === RANK_CARDS
          ? null
          : h(
              'div',
              { class: 'truth' },
              h('h2', { class: 'sheet__sub' }, 'The right order'),
              h('ol', { class: 'truth__list' }, ...answer.map((card) => h('li', {}, h('span', { class: 'truth__name' }, showName(card.name), ` ${seasonOf(card)}`), h('span', { class: 'truth__value' }, formatNumber(card.value))))),
            ),
        sourceLine(set.sources[puzzle.source]),
        shareBox(taggedShare(text, tag)),
      ),
      dailyShelf(day, stage.today, 'rank'),
    );
  }

  function draw(withFocus: boolean): void {
    if (rankOver(game)) stage.show(finished(), `Your score, ${title}`, withFocus);
    else stage.show(playing(), title, withFocus);
    fresh = -1;
  }

  if (rankOver(game)) keep();
  draw(focus);

  return {
    onKey(event) {
      if (rankOver(game) || !/^[1-5]$/.test(event.key)) return false;
      place(Number(event.key) - 1);
      return true;
    },
  };
}
