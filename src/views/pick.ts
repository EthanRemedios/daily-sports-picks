import { h } from '../dom';
import { MODE_NAME, dailySearch, type DailyModeId } from '../router';
import { LEAGUE_CHIP, PICK_LEAGUES, PICK_SPANS, SPAN_CHIP, pickLabel, type Pick } from '../shared/picks';

/**
 * The league and the seasons a daily game is played with, as two rows of
 * chips. Each chip is a link to the same game, same day, with that pick:
 * everyone who makes the same pick that day gets the same puzzle.
 */
export function pickBar(mode: DailyModeId, day: string, pick: Pick): HTMLElement {
  const row = <K extends 'league' | 'span'>(part: K, label: string, values: readonly Pick[K][], text: Record<Pick[K], string>): HTMLElement =>
    h(
      'div',
      { class: 'pickbar__row', role: 'group', 'aria-label': label },
      h('span', { class: 'pickbar__label', 'aria-hidden': 'true' }, label),
      h(
        'span',
        { class: 'pickbar__chips' },
        ...values.map((value) => {
          const next = { ...pick, [part]: value } as Pick;
          const search = dailySearch(mode, day, next);
          const on = pick[part] === value;
          return h(
            'a',
            { class: `chip${on ? ' is-on' : ''}`, href: search, 'data-nav': search, 'data-pick': `${part}:${value}`, 'aria-current': on ? 'true' : 'false' },
            text[value],
          );
        }),
      ),
    );
  return h(
    'nav',
    { class: 'pickbar', 'aria-label': `${MODE_NAME[mode]}: choose a league and seasons. Now: ${pickLabel(pick)}` },
    row('league', 'League', PICK_LEAGUES, LEAGUE_CHIP),
    row('span', 'Seasons', PICK_SPANS, SPAN_CHIP),
  );
}
