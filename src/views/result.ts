import { takeNews } from '../celebrate';
import { h } from '../dom';
import { roundTier } from '../modes/tiers';
import { challengeUrl } from '../router';
import { QUESTIONS_PER_ROUND, ROUNDS, ROUND_NAME } from '../shared/catalog';
import { formatDayShort } from '../shared/dates';
import { buildShareText } from '../share';
import { icon } from '../sprites';
import { results, roundRecord, score, type Attempt } from '../state';
import { lineupLink, newsBanner, roundTile, shareBox, squares, tierBadge, topBar, type App } from './common';

const SCORE_LINE = ['Nothing landed this time.', 'One on the board.', 'Two on the board.', 'A hat trick.', 'One away from a perfect round.', 'Five for five. A perfect round.'];

export function resultView(attempt: Attempt, today: string, app: App): HTMLElement {
  const hits = results(attempt);
  const total = score(attempt);
  const text = buildShareText({
    round: attempt.round,
    day: attempt.day,
    results: hits,
    url: challengeUrl(app.pageUrl(), attempt.day, attempt.round),
  });
  const others = ROUNDS.filter((round) => round !== attempt.round);

  return h(
    'section',
    { class: 'result', 'data-day': attempt.day, 'data-round': attempt.round, 'data-score': total },
    topBar(lineupLink(attempt.day, today, 'Lineup', 'back'), `${ROUND_NAME[attempt.round]}, ${formatDayShort(attempt.day)}`),
    h(
      'article',
      { class: 'sheet sheet--result', 'data-surface': attempt.round },
      total === QUESTIONS_PER_ROUND ? h('div', { class: 'prize' }, icon('trophy', { scale: 4 })) : null,
      h(
        'h1',
        { class: 'score', tabindex: -1, 'data-focus': true },
        h('span', { class: 'score__lead' }, 'You got '),
        h('span', { class: 'score__number' }, `${total} of ${QUESTIONS_PER_ROUND}`),
      ),
      squares(hits, QUESTIONS_PER_ROUND, 'Your answers, in order'),
      tierBadge(roundTier(total, QUESTIONS_PER_ROUND)),
      newsBanner(takeNews(attempt.day, roundRecord(attempt.round)), { best: false }),
      h('p', { class: 'score__line' }, SCORE_LINE[total] ?? ''),
      shareBox(text),
    ),
    h('h2', { class: 'subhead' }, 'Play another round'),
    h('nav', { class: 'tiles tiles--small', 'aria-label': 'Other rounds' }, ...others.map((round) => roundTile(attempt.day, round, { small: true }))),
  );
}
