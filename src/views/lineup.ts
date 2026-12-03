import { dayProgress } from '../celebrate';
import { h } from '../dom';
import { PARTY_MODES, RECORDS_SEARCH, type ModeId } from '../router';
import { formatDayLong, formatDayShort, msUntilNextDay } from '../shared/dates';
import { numberWord } from '../shared/format';
import { SITE_NAME } from '../share';
import { flicker } from '../sprites';
import { store } from '../store';
import { archiveLink, homeLink, modeCard, recordsLink, type App } from './common';
import { dailyCard } from './daily';
import { DAILY_MODES } from '../router';

/** What the home screen promises, built from the list of games so the words cannot drift from the game. */
const DAILY_LEDE = `${numberWord(DAILY_MODES.length).replace(/^./, (first) => first.toUpperCase())} new puzzles every day, and party games for a group. Pick the league and seasons for each puzzle.`;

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
  /** Show the daily games for this day. False when the day is from before they were added. */
  extras?: boolean;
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

/** How much of today's card is done: the daily games and the special, with any pick. */
function dayMeter(day: string): HTMLElement {
  const { done, count, total } = dayProgress(day);
  const text = count === 0 ? `Today’s card: ${total} to play` : count === total ? 'Clean sweep. Everything on today’s card is played.' : `Today’s card: ${count} of ${total} played`;
  return h(
    'p',
    { class: `daybar${count === total ? ' is-full' : ''}`, 'data-done': count, 'data-total': total },
    h('span', { class: 'daybar__pips', 'aria-hidden': 'true' }, ...done.map((on) => h('span', { class: `daybar__pip${on ? ' is-on' : ''}` }))),
    h('span', { class: 'daybar__text' }, text),
  );
}

/** The kinds of game on the home screen, one tab each. */
export const TABS = ['daily', 'party'] as const;
export type TabId = (typeof TABS)[number];
const TAB_NAME: Record<TabId, string> = { daily: 'Daily', party: 'Party' };

/** The tab that is open. Kept for the visit, so coming back from a game lands on the tab it was opened from. */
let openTab: TabId = 'daily';

/** Note which kind of game was last opened, so the lineup comes back on its tab. */
export function rememberTab(mode: ModeId | 'round'): void {
  openTab = (PARTY_MODES as readonly string[]).includes(mode) ? 'party' : 'daily';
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

export function lineupView(options: LineupOptions): HTMLElement {
  const { day, home, app } = options;
  const nextAt = localTime(app.now() + msUntilNextDay(app.now()));

  const head = home
    ? h(
        'header',
        { class: 'masthead' },
        h('h1', { class: 'wordmark', tabindex: -1, 'data-focus': true }, SITE_NAME),
        h('p', { class: 'masthead__date' }, h('time', { datetime: day }, formatDayLong(day))),
        h('p', { class: 'masthead__lede' }, DAILY_LEDE),
        streakChip(options.today),
        options.extras ? dayMeter(day) : null,
      )
    : h(
        'header',
        { class: 'masthead' },
        h('p', { class: 'masthead__back' }, homeLink('Today’s lineup', 'back')),
        h('h1', { class: 'wordmark wordmark--day', tabindex: -1, 'data-focus': true }, h('time', { datetime: day }, formatDayShort(day))),
        h('p', { class: 'masthead__lede' }, 'An earlier lineup. Same games everyone got that day, with any pick.'),
      );

  const dailyLabel = home ? 'Today’s games' : `Games for ${formatDayShort(day)}`;
  const daily: Array<HTMLElement | null> = [
    h('h2', { class: 'shelf' }, dailyLabel),
    h(
      'nav',
      { class: 'modes modes--daily', 'aria-label': dailyLabel },
      ...(options.extras ? DAILY_MODES.map((mode) => dailyCard(mode, day, options.today)) : []),
    ),
    home ? h('p', { class: 'lineup__next' }, `New puzzles arrive at ${nextAt} your time.`) : null,
  ];
  const tabs = home;
  const progress = tabs && options.extras ? dayProgress(day) : null;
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
            party: [h('p', { class: 'tabpanel__lede' }, 'One phone, passed around the table.'), h('nav', { class: 'modes', 'aria-label': 'Party games' }, ...PARTY_MODES.map((mode) => modeCard(mode)))],
          },
          progress ? { daily: `${progress.count}/${progress.total}` } : {},
        )
      : daily),
    h('p', { class: 'lineup__links' }, recordsLink('Your records'), archiveLink('Earlier lineups'), h('a', { class: 'link', href: '#how' }, 'How it works')),
  );
}
