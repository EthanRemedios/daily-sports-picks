import { h } from '../dom';
import { challengeUrl } from '../router';
import { QUESTIONS_PER_ROUND, ROUNDS, ROUND_NAME } from '../shared/catalog';
import { formatDayShort } from '../shared/dates';
import { buildShareText, canShareNatively, shareText } from '../share';
import { results, score, type Attempt } from '../state';
import { lineupLink, roundTile, squares, type App } from './common';

const SCORE_LINE = ['Nothing landed this time.', 'One on the board.', 'One away from perfect.', 'A perfect round.'];

export function resultView(attempt: Attempt, today: string, app: App): HTMLElement {
  const hits = results(attempt);
  const total = score(attempt);
  const text = buildShareText({
    round: attempt.round,
    day: attempt.day,
    results: hits,
    url: challengeUrl(app.pageUrl(), attempt.day, attempt.round),
  });

  const status = h('p', { class: 'share__status', role: 'status', 'aria-live': 'polite' });
  const manualText = h('textarea', { class: 'share__text', readonly: true, rows: 4, 'aria-label': 'Your result, ready to copy' }, text);
  const manual = h(
    'div',
    { class: 'share__manual', hidden: true },
    h('p', { class: 'note' }, 'Copying is blocked in this browser. Select the text and copy it yourself.'),
    manualText,
  );

  async function run(preferNative: boolean): Promise<void> {
    const outcome = await shareText(text, preferNative);
    if (outcome === 'copied') status.textContent = 'Copied. Paste it into your group chat.';
    else if (outcome === 'shared') status.textContent = 'Shared.';
    else if (outcome === 'cancelled') status.textContent = '';
    else {
      // Last resort, for browsers without the clipboard API (plain http, old WebViews):
      // show the text selected, and try the legacy copy command on it.
      manual.hidden = false;
      manualText.focus();
      manualText.select();
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      if (copied) {
        manual.hidden = true;
        status.textContent = 'Copied. Paste it into your group chat.';
      } else {
        status.textContent = '';
      }
    }
  }

  const native = canShareNatively();
  const buttons = h(
    'div',
    { class: 'share__buttons' },
    native
      ? h('button', { class: 'button button--primary', type: 'button', 'data-share': 'native', onclick: () => void run(true) }, 'Share result')
      : null,
    h(
      'button',
      { class: native ? 'button button--quiet' : 'button button--primary', type: 'button', 'data-share': 'copy', onclick: () => void run(false) },
      'Copy result',
    ),
  );

  const others = ROUNDS.filter((round) => round !== attempt.round);

  return h(
    'section',
    { class: 'result', 'data-day': attempt.day, 'data-round': attempt.round, 'data-score': total },
    h(
      'header',
      { class: 'bar' },
      lineupLink(attempt.day, today, 'Lineup', 'back'),
      h('p', { class: 'bar__where' }, `${ROUND_NAME[attempt.round]}, ${formatDayShort(attempt.day)}`),
    ),
    h(
      'article',
      { class: 'sheet sheet--result', 'data-surface': attempt.round },
      h(
        'h1',
        { class: 'score', tabindex: -1, 'data-focus': true },
        h('span', { class: 'score__lead' }, 'You got '),
        h('span', { class: 'score__number' }, `${total} of ${QUESTIONS_PER_ROUND}`),
      ),
      squares(hits, QUESTIONS_PER_ROUND, 'Your answers, in order'),
      h('p', { class: 'score__line' }, SCORE_LINE[total] ?? ''),
      h('div', { class: 'share' }, buttons, status, manual),
    ),
    h('h2', { class: 'subhead' }, 'Play another round'),
    h('nav', { class: 'tiles tiles--small', 'aria-label': 'Other rounds' }, ...others.map((round) => roundTile(attempt.day, round, { small: true }))),
  );
}
