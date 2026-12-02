import { dayProgress } from '../celebrate';
import { h } from '../dom';
import { allPacksProgress } from '../modes/packs';
import { ARCADE_MODES, PACKS_SEARCH, PARTY_MODES, RECORDS_SEARCH, type ModeId } from '../router';
import { LEAGUES, QUESTIONS_PER_ROUND, ROUNDS } from '../shared/catalog';
import { formatDayLong, formatDayShort, msUntilNextDay } from '../shared/dates';
import { numberWord } from '../shared/format';
import { SITE_NAME } from '../share';
import { flicker } from '../sprites';
import { store } from '../store';
import { archiveLink, homeLink, keyboardHint, modeCard, recordsLink, roundTile, type App } from './common';
import { dailyCard, specialCard } from './daily';
import { DAILY_MODES } from '../router';

/** "Four rounds, five questions each." Built from the catalog so the words cannot drift from the game. */
const ROUNDS_LEDE = `${numberWord(ROUNDS.length).replace(/^./, (first) => first.toUpperCase())} rounds, ${numberWord(QUESTIONS_PER_ROUND)} questions each.`;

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
  /** Show the arcade and party shelves. False when their data is not published. */
  arcade?: boolean;
  /** Show the daily games for this day. False when the day is from before they were added. */
  extras?: boolean;
  /** The version of the question pool the day's special and the packs are drawn from. Leave out where there is none. */
  pool?: string | null;
  app: App;
}

/** The streak, as a link to the record book. */
function streakChip(today: string): HTMLElement {
  const streak = store.streak(today);
  const days = streak.current === 1 ? '1-day streak' : `${streak.current}-day streak`;
  const text = streak.current === 0 ? 'Start a streak: finish any game today' : streak.playedToday ? days : `${days}. Play today to keep it`;
  return h(
    'a',
    { class: `streak-chip${streak.current > 0 ? ' is-lit' : ''}`, href: RECORDS_SEARCH, 'data-nav': RECORDS_SEARCH, 'data-streak': streak.current },
    h('span', { class: 'streak-chip__art', 'aria-hidden': 'true' }, flicker(2)),
    h('span', { class: 'streak-chip__text' }, text),
  );
}

/** How much of today's card is done: the four rounds, the daily games and the special. */
function dayMeter(day: string, special: boolean): HTMLElement {
  const { done, count, total } = dayProgress(day, special);
  const text = count === 0 ? `Today’s card: ${total} to play` : count === total ? 'Clean sweep. Everything on today’s card is played.' : `Today’s card: ${count} of ${total} played`;
  return h(
    'p',
    { class: `daybar${count === total ? ' is-full' : ''}`, 'data-done': count, 'data-total': total },
    h('span', { class: 'daybar__pips', 'aria-hidden': 'true' }, ...done.map((on) => h('span', { class: `daybar__pip${on ? ' is-on' : ''}` }))),
    h('span', { class: 'daybar__text' }, text),
  );
}

/** What an arcade card says once the day's run is on the books. */
function arcadeStatus(mode: ModeId, day: string): string | null {
  if (mode === 'streak') {
    const done = store.finished(day, 'streak');
    return done ? `Today: ${done.score} in a row` : null;
  }
  if (mode === 'blitz') {
    const done = store.finished(day, 'blitz');
    return done ? `Today: ${done.score} right` : null;
  }
  if (mode === 'mystery') {
    const done = LEAGUES.map((league) => store.finished(day, `mystery:${league}`)).filter((finish) => finish !== null);
    return done.length > 0 ? `Today: ${done.filter((finish) => finish.score > 0).length} of ${LEAGUES.length} named` : null;
  }
  return null;
}

export function lineupView(options: LineupOptions): HTMLElement {
  const { day, home, app } = options;
  /** The special is drawn from the same published pool as the arcade decks. */
  const special = Boolean(options.extras && options.pool);
  const nextAt = localTime(app.now() + msUntilNextDay(app.now()));

  const head = home
    ? h(
        'header',
        { class: 'masthead' },
        h('h1', { class: 'wordmark', tabindex: -1, 'data-focus': true }, SITE_NAME),
        h('p', { class: 'masthead__date' }, h('time', { datetime: day }, formatDayLong(day))),
        h('p', { class: 'masthead__lede' }, ROUNDS_LEDE),
        streakChip(options.today),
        options.extras ? dayMeter(day, special) : null,
      )
    : h(
        'header',
        { class: 'masthead' },
        h('p', { class: 'masthead__back' }, homeLink('Today’s lineup', 'back')),
        h('h1', { class: 'wordmark wordmark--day', tabindex: -1, 'data-focus': true }, h('time', { datetime: day }, formatDayShort(day))),
        h('p', { class: 'masthead__lede' }, 'An earlier lineup. Same rounds and games everyone got that day.'),
      );

  const dailyLabel = home ? 'Today’s games' : `Games for ${formatDayShort(day)}`;
  const packs = home && options.arcade && options.pool ? allPacksProgress(options.pool) : null;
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
    options.extras ? h('h2', { class: 'shelf' }, dailyLabel) : null,
    options.extras
      ? h('nav', { class: 'modes modes--daily', 'aria-label': dailyLabel }, special ? specialCard(day, options.today) : null, ...DAILY_MODES.map((mode) => dailyCard(mode, day, options.today)))
      : null,
    home && options.arcade ? h('h2', { class: 'shelf' }, 'Arcade') : null,
    home && options.arcade
      ? h(
          'nav',
          { class: 'modes', 'aria-label': 'Arcade modes' },
          ...ARCADE_MODES.map((mode) => modeCard(mode, { status: arcadeStatus(mode, day), done: arcadeStatus(mode, day) !== null })),
          packs ? modeCard('pack', { search: PACKS_SEARCH, status: packs.played > 0 ? `${packs.played} of ${packs.total} sets` : null, done: packs.played === packs.total }) : null,
        )
      : null,
    home && options.arcade ? h('h2', { class: 'shelf' }, 'Party') : null,
    home && options.arcade ? h('nav', { class: 'modes', 'aria-label': 'Party games' }, ...PARTY_MODES.map((mode) => modeCard(mode))) : null,
    home ? h('p', { class: 'lineup__next' }, `The next lineup arrives at ${nextAt} your time.`) : null,
    keyboardHint('Keyboard: press 1 to 4 to start a round.'),
    h('p', { class: 'lineup__links' }, recordsLink('Your records'), archiveLink('Earlier lineups'), h('a', { class: 'link', href: '#how' }, 'How it works')),
  );
}
