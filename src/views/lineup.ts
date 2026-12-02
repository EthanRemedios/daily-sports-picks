import { h } from '../dom';
import { ROUNDS } from '../shared/catalog';
import { formatDayLong, formatDayShort, msUntilNextDay } from '../shared/dates';
import { SITE_NAME } from '../share';
import { archiveLink, homeLink, keyboardHint, roundTile, type App } from './common';

function localTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export interface LineupOptions {
  day: string;
  today: string;
  /** True on the home screen, false when a specific past day was opened. */
  home: boolean;
  /** A new day started while the page was open. */
  justRolledOver?: boolean;
  app: App;
}

export function lineupView(options: LineupOptions): HTMLElement {
  const { day, home, app } = options;
  const nextAt = localTime(app.now() + msUntilNextDay(app.now()));

  const head = home
    ? h(
        'header',
        { class: 'masthead' },
        h('h1', { class: 'wordmark', tabindex: -1, 'data-focus': true }, SITE_NAME),
        h('p', { class: 'masthead__date' }, h('time', { datetime: day }, formatDayLong(day))),
        h('p', { class: 'masthead__lede' }, 'Four rounds, three questions each.'),
      )
    : h(
        'header',
        { class: 'masthead' },
        h('p', { class: 'masthead__back' }, homeLink('Today’s lineup', 'back')),
        h('h1', { class: 'wordmark wordmark--day', tabindex: -1, 'data-focus': true }, h('time', { datetime: day }, formatDayShort(day))),
        h('p', { class: 'masthead__lede' }, 'An earlier lineup. Same four rounds, same questions everyone got that day.'),
      );

  return h(
    'section',
    { class: 'lineup', 'data-day': day },
    head,
    options.justRolledOver ? h('p', { class: 'flash', role: 'status' }, 'A new day just started. This is the new lineup.') : null,
    h(
      'nav',
      { class: 'tiles', 'aria-label': home ? 'Today’s rounds' : `Rounds for ${formatDayShort(day)}` },
      ...ROUNDS.map((round, i) => roundTile(day, round, { shortcut: i + 1 })),
    ),
    home ? h('p', { class: 'lineup__next' }, `The next lineup arrives at ${nextAt} your time.`) : null,
    keyboardHint('Keyboard: press 1 to 4 to start a round.'),
    h('p', { class: 'lineup__links' }, archiveLink('Earlier lineups'), h('a', { class: 'link', href: '#how' }, 'How it works')),
  );
}
