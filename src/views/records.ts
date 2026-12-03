import { h, srOnly } from '../dom';
import { allPacksProgress } from '../modes/packs';
import { MODE_NAME, type DailyModeId } from '../router';
import { LEAGUES, LEAGUE_INFO, QUESTIONS_PER_ROUND, ROUNDS, ROUND_NAME } from '../shared/catalog';
import { formatDayShort } from '../shared/dates';
import { ALL_PICKS, pickTag, pickedId } from '../shared/picks';
import { flicker, icon } from '../sprites';
import { BLITZ_SECONDS } from '../modes/blitz';
import { roundRecord } from '../state';
import { eraseEverything, store, type Totals } from '../store';
import { homeLink, topBar, type App } from './common';

/** How many days the calendar strip shows. */
const STRIP_DAYS = 14;

function average(totals: Totals, digits = 1): string {
  return totals.played === 0 ? '0' : (totals.score / totals.played).toFixed(digits).replace(/\.0$/, '');
}

function plays(count: number): string {
  return count === 1 ? '1 played' : `${count} played`;
}

/** One line per daily game, saying what is worth saying about it. */
function gameLine(mode: DailyModeId, totals: Totals): string {
  switch (mode) {
    case 'cuts':
      return `${plays(totals.played)} · best ${totals.best} points · average ${average(totals, 0)}`;
    case 'squads':
      return `${plays(totals.played)} · ${totals.perfect} solved`;
    case 'rank':
      return `${plays(totals.played)} · average ${average(totals)} of 5 · ${totals.perfect} perfect`;
    case 'bust':
      return `${plays(totals.played)} · ${totals.wins} safe · ${totals.perfect} right on the number`;
    case 'nameplate':
      return `${plays(totals.played)} · ${totals.wins} solved${totals.best > 0 ? ` · best: ${7 - totals.best === 1 ? 'first guess' : `${7 - totals.best} guesses`}` : ''}`;
  }
}

function row(name: string, text: string): HTMLElement {
  return h('li', { class: 'ledger__row' }, h('span', { class: 'ledger__name' }, name), h('span', { class: 'ledger__text' }, text));
}

export interface RecordsOptions {
  today: string;
  /** The version of the question pool the packs are drawn from, when there is one. */
  pool?: string | null;
  app: App;
}

/** The record book: the streak, and what has been played, all from this device. */
export function recordsView(options: RecordsOptions): HTMLElement {
  const { today, app } = options;
  const streak = store.streak(today);
  const totals = store.everyTotal();
  const recent = store.recent(today, STRIP_DAYS);

  const rounds = ROUNDS.flatMap((round) => {
    const own = totals[roundRecord(round)];
    return own ? [row(ROUND_NAME[round], `${plays(own.played)} · average ${average(own)} of ${QUESTIONS_PER_ROUND} · ${own.perfect} perfect`)] : [];
  });
  // One row per game and pick played: each pick is its own puzzle, so its bests are its own.
  const games = (['cuts', 'squads', 'rank', 'bust', 'nameplate'] as const).flatMap((mode) =>
    ALL_PICKS.flatMap((pick) => {
      const own = totals[pickedId(mode, pick)];
      const tag = pickTag(pick);
      return own ? [row(tag ? `${MODE_NAME[mode]} · ${tag}` : MODE_NAME[mode], gameLine(mode, own))] : [];
    }),
  );
  const special = totals.special ? [row('Daily special', `${plays(totals.special.played)} · average ${average(totals.special)} of ${QUESTIONS_PER_ROUND} · ${totals.special.perfect} perfect`)] : [];
  const mystery = LEAGUES.flatMap((league) => {
    const own = totals[`mystery:${league}`];
    return own ? [row(`Mystery Player, ${LEAGUE_INFO[league].name}`, `${plays(own.played)} · ${own.wins} solved · best ${own.best} points`)] : [];
  });
  const packs = options.pool ? allPacksProgress(options.pool) : null;
  const arcade = [
    ...(totals.streak ? [row('Sudden Death', `Best run: ${totals.streak.best} in a row`)] : []),
    ...BLITZ_SECONDS.flatMap((clock) => {
      const own = totals[`blitz:${clock}`];
      return own && own.best > 0 ? [row(`Blitz, ${clock} seconds`, `Best: ${own.best} right`)] : [];
    }),
    ...mystery,
    ...(packs && packs.played > 0 ? [row('Packs', `${packs.played} of ${packs.total} sets played · ${packs.perfect} perfect`)] : []),
  ];

  const confirm = h(
    'div',
    { class: 'erase__confirm', hidden: true },
    h('p', { class: 'note' }, 'This clears your streak, every result and any game in progress on this device. It cannot be undone.'),
    h(
      'div',
      { class: 'erase__buttons' },
      h(
        'button',
        {
          class: 'button button--primary',
          type: 'button',
          'data-erase-yes': true,
          onclick: () => {
            eraseEverything();
            app.refresh();
          },
        },
        'Yes, erase it all',
      ),
      h(
        'button',
        {
          class: 'button button--quiet',
          type: 'button',
          'data-erase-no': true,
          onclick: () => {
            confirm.hidden = true;
            ask.hidden = false;
            ask.focus();
          },
        },
        'Keep it',
      ),
    ),
  );
  const ask: HTMLButtonElement = h(
    'button',
    {
      class: 'button button--quiet',
      type: 'button',
      'data-erase': true,
      ...(store.empty() ? { disabled: true } : {}),
      onclick: () => {
        ask.hidden = true;
        confirm.hidden = false;
        confirm.querySelector<HTMLElement>('[data-erase-no]')?.focus();
      },
    },
    'Erase everything saved here',
  );

  const nothing = rounds.length + games.length + arcade.length + special.length === 0;
  return h(
    'section',
    { class: 'records', 'data-streak': streak.current, 'data-best': streak.best },
    topBar(homeLink('Lineup', 'back'), 'Your records'),
    h(
      'article',
      { class: 'sheet sheet--records', 'data-surface': 'mixed' },
      h('div', { class: 'prize' }, streak.current > 0 ? flicker(4) : icon('medal', { scale: 4 })),
      h(
        'h1',
        { class: 'score', tabindex: -1, 'data-focus': true },
        h('span', { class: 'score__number score__number--small' }, streak.current === 1 ? '1-day streak' : `${streak.current}-day streak`),
      ),
      h(
        'p',
        { class: 'score__line' },
        streak.current === 0
          ? 'Finish any daily game today to start one.'
          : streak.playedToday
            ? `Today is in the books. Longest so far: ${streak.best === 1 ? '1 day' : `${streak.best} days`}.`
            : `Play today to keep it going. Longest so far: ${streak.best === 1 ? '1 day' : `${streak.best} days`}.`,
      ),
      h(
        'ol',
        { class: 'strip', 'aria-label': `The last ${STRIP_DAYS} days` },
        ...recent.map((entry) => {
          const played = Object.values(entry.done).some((finish) => finish.on === entry.day);
          return h(
            'li',
            { class: `strip__day${played ? ' is-on' : ''}${entry.day === today ? ' is-today' : ''}`, 'data-day': entry.day, 'data-played': String(played) },
            h('span', { 'aria-hidden': 'true' }, String(Number(entry.day.slice(8)))),
            srOnly(`${formatDayShort(entry.day)}: ${played ? 'played' : 'not played'}`),
          );
        }),
      ),
      h('p', { class: 'note' }, 'A day counts when you finish any of its games on its own date. Days turn over at 00:00 UTC.'),
      nothing ? h('p', { class: 'records__empty' }, 'Nothing played yet. Your results will collect here.') : null,
      rounds.length > 0 ? h('h2', { class: 'sheet__sub' }, 'Daily rounds (retired)') : null,
      rounds.length > 0 ? h('ul', { class: 'ledger' }, ...rounds) : null,
      games.length + special.length > 0 ? h('h2', { class: 'sheet__sub' }, 'Daily games') : null,
      games.length + special.length > 0 ? h('ul', { class: 'ledger' }, ...games, ...special) : null,
      arcade.length > 0 ? h('h2', { class: 'sheet__sub' }, 'Arcade') : null,
      arcade.length > 0 ? h('ul', { class: 'ledger' }, ...arcade) : null,
      h('h2', { class: 'sheet__sub' }, 'What is saved'),
      h(
        'p',
        { class: 'note' },
        store.lasting()
          ? `Your answers, results and streak are kept in this browser, on this device only. Nothing is sent anywhere and there is no account. Day-by-day detail is kept for about four months; totals stay until you erase them.`
          : 'This browser is not letting the game save anything, so your results last only until you close the page.',
      ),
      h('div', { class: 'erase' }, ask, confirm),
    ),
  );
}
