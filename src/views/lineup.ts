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

/** The kinds of game on the home screen, one tab each. */
export const TABS = ['daily', 'arcade', 'party'] as const;
export type TabId = (typeof TABS)[number];
const TAB_NAME: Record<TabId, string> = { daily: 'Daily', arcade: 'Arcade', party: 'Party' };

/** The tab that is open. Kept for the visit, so coming back from a game lands on the tab it was opened from. */
let openTab: TabId = 'daily';

/** Note which kind of game was last opened, so the lineup comes back on its tab. */
export function rememberTab(mode: ModeId | 'round' | 'packs'): void {
  openTab = mode === 'imposter' || mode === 'closest' ? 'party' : mode === 'streak' || mode === 'blitz' || mode === 'mystery' || mode === 'pack' || mode === 'packs' ? 'arcade' : 'daily';
}

/**
 * Tabs over the three kinds of game. The panels are all in the page; a tab
 * shows one and hides the others, without redrawing anything. Left and right
 * arrows move between tabs, as tabs usually do.
 */
function tabbed(panels: Record<TabId, Array<HTMLElement | null>>, badges: Partial<Record<TabId, string>>): HTMLElement[] {
  const buttons = new Map<TabId, HTMLButtonElement>();
  const boxes = new Map<TabId, HTMLElement>();
  const show = (tab: TabId, focus: boolean): void => {
    openTab = tab;
    for (const id of TABS) {
      const on = id === tab;
      const button = buttons.get(id) as HTMLButtonElement;
      button.setAttribute('aria-selected', String(on));
      button.tabIndex = on ? 0 : -1;
      (boxes.get(id) as HTMLElement).hidden = !on;
    }
    if (focus) (buttons.get(tab) as HTMLButtonElement).focus({ preventScroll: true });
  };
  for (const id of TABS) {
    const button = h(
      'button',
      { class: 'tab', type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': `panel-${id}`, 'data-tab': id, onclick: () => show(id, false) },
      h('span', { class: 'tab__name' }, TAB_NAME[id]),
      badges[id] ? h('span', { class: 'tab__badge' }, badges[id] as string) : null,
    ) as HTMLButtonElement;
    button.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (step === 0) return;
      event.preventDefault();
      // Keep the arrow from also reaching the page's own shortcuts.
      event.stopPropagation();
      show(TABS[(TABS.indexOf(id) + step + TABS.length) % TABS.length] as TabId, true);
    });
    buttons.set(id, button);
    boxes.set(id, h('div', { class: 'tabpanel', role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}`, 'data-panel': id }, ...panels[id]));
  }
  show(openTab, false);
  return [h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Kinds of game' }, ...TABS.map((id) => buttons.get(id) as HTMLElement)), ...TABS.map((id) => boxes.get(id) as HTMLElement)];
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
  const daily: Array<HTMLElement | null> = [
    h(
      'nav',
      { class: 'tiles', 'aria-label': home ? 'Today’s rounds' : `Rounds for ${formatDayShort(day)}` },
      ...ROUNDS.map((round, i) => roundTile(day, round, { shortcut: i + 1 })),
    ),
    options.extras ? h('h2', { class: 'shelf' }, dailyLabel) : null,
    options.extras
      ? h('nav', { class: 'modes modes--daily', 'aria-label': dailyLabel }, special ? specialCard(day, options.today) : null, ...DAILY_MODES.map((mode) => dailyCard(mode, day, options.today)))
      : null,
    home ? h('p', { class: 'lineup__next' }, `The next lineup arrives at ${nextAt} your time.`) : null,
    keyboardHint('Keyboard: press 1 to 4 to start a round.'),
  ];
  const tabs = home && options.arcade;
  const progress = tabs && options.extras ? dayProgress(day, special) : null;
  return h(
    'section',
    { class: 'lineup', 'data-day': day },
    head,
    options.justRolledOver ? h('p', { class: 'flash', role: 'status' }, 'A new day just started. This is the new lineup.') : null,
    // Today's lineup sorts its games into tabs. An earlier day has only its own rounds and games, so it needs none.
    ...(tabs
      ? tabbed(
          {
            daily,
            arcade: [
              h('p', { class: 'tabpanel__lede' }, 'Play as much as you like. The first run of the day is the same for everyone.'),
              h(
                'nav',
                { class: 'modes', 'aria-label': 'Arcade modes' },
                ...ARCADE_MODES.map((mode) => modeCard(mode, { status: arcadeStatus(mode, day), done: arcadeStatus(mode, day) !== null })),
                packs ? modeCard('pack', { search: PACKS_SEARCH, status: packs.played > 0 ? `${packs.played} of ${packs.total} sets` : null, done: packs.played === packs.total }) : null,
              ),
            ],
            party: [h('p', { class: 'tabpanel__lede' }, 'One phone, passed around the table.'), h('nav', { class: 'modes', 'aria-label': 'Party games' }, ...PARTY_MODES.map((mode) => modeCard(mode)))],
          },
          progress ? { daily: `${progress.count}/${progress.total}` } : {},
        )
      : daily),
    h('p', { class: 'lineup__links' }, recordsLink('Your records'), archiveLink('Earlier lineups'), h('a', { class: 'link', href: '#how' }, 'How it works')),
  );
}
