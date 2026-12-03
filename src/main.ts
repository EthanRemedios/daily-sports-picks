import './styles.css';
import { takeFinish } from './celebrate';
import { LoadError, loadDailyIndex, loadDaily, loadExtras, loadGrid, loadIndex, loadDay, resetData } from './data';
import { h } from './dom';
import { celebrate, runCounts, stagger } from './fx';
import { MODES, MODE_NAME, dailySearch, isDailyMode, parseRoute, roundSearch, type DailyModeId, type Route } from './router';
import { openClosest } from './screens/closest';
import { openGrid } from './screens/grid';
import { openImposter } from './screens/imposter';
import { openNameplate } from './screens/nameplate';
import { openRare } from './screens/rare';
import { openRound } from './screens/round';
import { openStatLine } from './screens/statline';
import type { Screen, Stage } from './screens/types';
import { addDays, formatDayShort, utcDay } from './shared/dates';
import { extrasFor, type ArcadePool, type PartySet } from './shared/extras';
import type { NameplateSet } from './shared/games';
import { DEFAULT_PICK, dailyFor, firstDailyDay, parsePickKey, pickKey, type DailyIndex, type Pick } from './shared/picks';
import type { RareSet } from './shared/rare';
import type { StatLineSet } from './shared/statline';
import { store } from './store';
import type { DayIndex, DayManifest } from './shared/types';
import { SITE_NAME } from './share';
import { archiveView } from './views/archive';
import { homeLink, noticeView, type App } from './views/common';
import { lineupView, rememberTab } from './views/lineup';
import { recordsView } from './views/records';

const root = document.getElementById('app') as HTMLElement;
const announcer = document.getElementById('announcer') as HTMLElement;

/** Where we are. Kept in memory as well as in the address bar, in case the page cannot rewrite its address. */
let search = window.location.search;
/** Guards against a slow load finishing after the person has already moved on. */
let renderToken = 0;
/** The day the home screen is currently showing, or null on any other screen. */
let homeDay: string | null = null;
let rolledOver = false;
/** The game screen that is up, if any. It gets the keys and is told when it leaves. */
let current: Screen | null = null;
/** True until the first screen has been shown. */
let firstPaint = true;

const app: App = {
  go,
  refresh: () => void render(false),
  now: () => Date.now(),
  pageUrl: () => window.location.href,
};

function go(nextSearch: string, replace = false): void {
  search = nextSearch;
  const address = nextSearch === '' ? window.location.pathname : nextSearch;
  try {
    if (replace) window.history.replaceState(null, '', address);
    else window.history.pushState(null, '', address);
  } catch {
    // Some embedded frames forbid rewriting the address. The page still works from memory.
  }
  if (!replace) {
    void render(true);
    window.scrollTo(0, 0);
  }
}

/**
 * Put a view on screen. A view that is arrived at (a new place, a new
 * question, a result) plays its entrance; a view redrawn in place, such as a
 * question that has just been answered, does not.
 */
function mount(node: HTMLElement, title: string, focus: boolean): void {
  if (focus || firstPaint) {
    node.classList.add('is-entering');
    stagger(node);
  }
  firstPaint = false;
  root.replaceChildren(node);
  document.title = title === SITE_NAME ? SITE_NAME : `${title} | ${SITE_NAME}`;
  if (focus) root.querySelector<HTMLElement>('[data-focus]')?.focus({ preventScroll: true });
  runCounts(node);
  // The first screen after a game goes in the books is its result.
  if (takeFinish()) celebrate(node);
}

function retryButton(): HTMLElement {
  return h(
    'p',
    {},
    h(
      'button',
      {
        class: 'button button--primary',
        type: 'button',
        onclick: () => {
          resetData();
          void render(true);
        },
      },
      'Try again',
    ),
  );
}

/**
 * The days there is something to play: every day from the first daily games
 * up to today, and the days published with the old four rounds (whose links
 * still open).
 */
function openDays(index: DayIndex, daily: DailyIndex, today: string): string[] {
  const days = new Set(index.days.filter((day) => day <= today));
  const first = firstDailyDay(daily.versions);
  if (first) for (let day = first; day <= today; day = addDays(day, 1)) days.add(day);
  return [...days].sort();
}

function coverageSentence(days: readonly string[]): string {
  const first = days[0];
  if (!first) return 'Nothing has been published yet.';
  return `Lineups are open from ${formatDayShort(first)} up to today.`;
}

/** Why a day cannot be played, or null when it can. */
function dayProblem(day: string, today: string, index: DayIndex, daily: DailyIndex): { title: string; body: string[] } | null {
  const open = openDays(index, daily, today);
  if (day <= today && !open.includes(day)) {
    return {
      title: `No lineup for ${formatDayShort(day)}`,
      body: [`That date is from before the site opened. ${coverageSentence(open)}`],
    };
  }
  if (day > today) {
    return {
      title: `This lineup opens ${formatDayShort(day)}`,
      body: ['Every lineup opens at 00:00 UTC on its date, for everyone at the same moment. Until then, here is what you can play.'],
    };
  }
  return null;
}

function loadFailure(error: unknown, today: string, focus: boolean): void {
  const reason = error instanceof LoadError ? error.message : 'Something went wrong.';
  mount(noticeView({ title: 'The game did not load', body: [`${reason} Check your connection and try again.`], today, action: retryButton() }), 'Not loaded', focus);
}

const INVALID: Record<'day' | 'round' | 'mode' | 'league' | 'span', (value: string, today: string) => string> = {
  day: (value, today) => `“${value}” is not a date. A lineup link uses a day like ${today}.`,
  round: (value) => `“${value}” is not a round. The rounds are nhl, nba, nfl and mixed.`,
  mode: (value) => `“${value}” is not a game. The games are ${MODES.join(', ')}.`,
  league: (value) => `“${value}” is not a league. The leagues are nhl, nba and nfl (and all, for a daily game).`,
  span: (value) => `“${value}” is not a span of seasons. A daily game takes all, 10 or 5.`,
};

async function render(focus: boolean): Promise<void> {
  const token = (renderToken += 1);
  const today = utcDay(app.now());
  const route = parseRoute(search, today);
  const justRolledOver = rolledOver;
  rolledOver = false;
  homeDay = null;
  current?.dispose?.();
  current = null;

  let index: DayIndex;
  let daily: DailyIndex;
  try {
    [index, daily] = await Promise.all([loadIndex(), loadDailyIndex()]);
  } catch (error) {
    if (token === renderToken) loadFailure(error, today, focus);
    return;
  }
  if (token !== renderToken) return;

  if (route.view === 'invalid') {
    mount(noticeView({ title: 'That link does not match a lineup', body: [INVALID[route.reason](route.value, today)], published: openDays(index, daily, today), today }), 'Link not recognized', focus);
    return;
  }

  if (route.view === 'archive') {
    mount(archiveView(openDays(index, daily, today), today), 'Earlier lineups', focus);
    return;
  }

  if (route.view === 'records') {
    mount(recordsView({ today, app }), 'Your records', focus);
    return;
  }

  if (route.view === 'retired') {
    mount(
      noticeView({ title: 'That game has been retired', body: ['The Daily Tally now has six games: Stat Line, Rare Finds and Nameplate every day, and Imposter, Closest Wins and Big Board for a group.'], today, action: h('p', {}, homeLink('Go to today’s games', 'button button--primary')) }),
      'Game retired',
      focus,
    );
    return;
  }

  if (route.view === 'mode') {
    rememberTab(route.mode);
    await renderMode(route, index, daily, today, token, focus);
    return;
  }

  if (route.view === 'home') {
    const games = dailyFor(daily.versions, today) !== null;
    if (!games) {
      mount(noticeView({ title: 'Today’s games are not published yet', body: [`${coverageSentence(openDays(index, daily, today))}`], published: openDays(index, daily, today), today, action: null }), SITE_NAME, focus);
      return;
    }
    homeDay = today;
    mount(lineupView({ day: today, today, home: true, justRolledOver, extras: games, app }), SITE_NAME, focus);
    return;
  }

  const problem = dayProblem(route.day, today, index, daily);
  if (problem) {
    mount(noticeView({ ...problem, published: openDays(index, daily, today), today }), problem.title, focus);
    return;
  }

  if (route.view === 'day') {
    const home = route.day === today;
    mount(
      lineupView({ day: route.day, today, home, extras: dailyFor(daily.versions, route.day) !== null, app }),
      `Lineup for ${formatDayShort(route.day)}`,
      focus,
    );
    return;
  }

  // An old round link: the four daily rounds are retired, but the days published with them still open.
  if (!index.days.includes(route.day)) {
    mount(noticeView({ title: 'The daily rounds are retired', body: ['The four rounds of five questions are no longer published. Today’s games are on the home screen.'], published: openDays(index, daily, today), today }), 'Rounds retired', focus);
    return;
  }

  // A round. The day is now fixed for as long as this round is on screen: it is in
  // the route and in the address, and nothing below ever asks the clock again.
  if (!route.pinned) go(roundSearch(route.day, route.round), true);

  let manifest: DayManifest;
  try {
    manifest = await loadDay(route.day);
  } catch (error) {
    if (token === renderToken) loadFailure(error, today, focus);
    return;
  }
  if (token !== renderToken) return;
  current = openRound(stage(today), manifest, route.day, route.round, focus);
}

function stage(today: string): Stage {
  return {
    app,
    show: mount,
    announce: (text) => {
      announcer.textContent = text;
    },
    root,
    today,
  };
}

type OpenDaily = (stage: Stage, set: unknown, from: string, day: string, pick: Pick, focus: boolean) => Screen;

/** The three daily games. Each reads its own list for the pick, and nothing else. */
const OPEN_DAILY: Record<DailyModeId, OpenDaily> = {
  statline: (stage, set, from, day, pick, focus) => openStatLine(stage, set as StatLineSet, from, day, pick, focus),
  rare: (stage, set, from, day, pick, focus) => openRare(stage, set as RareSet, from, day, pick, focus),
  nameplate: (stage, set, from, day, pick, focus) => openNameplate(stage, set as NameplateSet, from, day, pick, focus),
};

async function renderMode(route: Extract<Route, { view: 'mode' }>, index: DayIndex, daily: DailyIndex, today: string, token: number, focus: boolean): Promise<void> {
  if (isDailyMode(route.mode)) {
    await renderDaily(route, route.mode, index, daily, today, token, focus);
    return;
  }
  // Party games are the same every day: they use whatever version is current.
  const name = MODE_NAME[route.mode];
  try {
    if (route.mode === 'grid') {
      const ref = dailyFor(daily.versions, today);
      if (!ref) throw new LoadError('Big Board is not published on this site.', true);
      const bank = await loadGrid(ref.id);
      if (token === renderToken) current = openGrid(stage(today), bank, focus);
      return;
    }
    const ref = extrasFor(index.extras, today);
    if (!ref) {
      mount(noticeView({ title: `${name} is not available yet`, body: ['This game has not been published on this site.'], today }), name, focus);
      return;
    }
    if (route.mode === 'imposter') {
      const words = await loadExtras<PartySet>(ref.id, 'party');
      if (token === renderToken) current = openImposter(stage(today), words, focus);
    } else {
      const pool = await loadExtras<ArcadePool>(ref.id, 'arcade');
      if (token === renderToken) current = openClosest(stage(today), pool, focus);
    }
  } catch (error) {
    if (token === renderToken) loadFailure(error, today, focus);
  }
}

/**
 * A daily game, played with a pick: the league and seasons in the link, or the
 * pick last used for that game on this device, or all leagues and every season.
 */
async function renderDaily(route: Extract<Route, { view: 'mode' }>, mode: DailyModeId, index: DayIndex, daily: DailyIndex, today: string, token: number, focus: boolean): Promise<void> {
  const name = MODE_NAME[mode];
  if (route.day > today) {
    mount(
      noticeView({ title: `This ${name} opens ${formatDayShort(route.day)}`, body: ['Every daily game opens at 00:00 UTC on its date, for everyone at the same moment.'], published: openDays(index, daily, today), today }),
      name,
      focus,
    );
    return;
  }
  const ref = dailyFor(daily.versions, route.day);
  if (!ref) {
    mount(noticeView({ title: `No ${name} for ${formatDayShort(route.day)}`, body: ['That date is from before this game was added.'], published: openDays(index, daily, today), today }), name, focus);
    return;
  }
  const remembered = store.pickFor(mode);
  const pick = route.pick ?? (remembered ? parsePickKey(remembered) : null) ?? DEFAULT_PICK;
  // The day and the pick are fixed in the address for as long as the game is on screen.
  if (!route.pinned || !route.pick) go(dailySearch(mode, route.day, pick), true);
  store.setPick(mode, pickKey(pick));
  try {
    const set = await loadDaily<{ v: number; id: string }>(ref.id, mode, pickKey(pick));
    if (token !== renderToken) return;
    current = OPEN_DAILY[mode](stage(today), set, ref.from, route.day, pick, focus);
  } catch (error) {
    if (token === renderToken) loadFailure(error, today, focus);
  }
}

// ---- navigation inside the site

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-nav]') : null;
  if (!link) return;
  event.preventDefault();
  // The home screen promises today's lineup. If the UTC day changed while it
  // sat open, show the new lineup instead of quietly starting yesterday's game.
  if (homeDay && utcDay(app.now()) !== homeDay && link.matches('.tile, .mode')) {
    rolledOver = true;
    resetData();
    void render(true);
    return;
  }
  go(link.getAttribute('data-nav') ?? '');
});

window.addEventListener('popstate', () => {
  search = window.location.search;
  void render(true);
});

// ---- keyboard play

document.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  const target = event.target;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) return;

  if (current?.onKey?.(event)) {
    event.preventDefault();
    return;
  }
  if (current) return;

  if (/^[1-4]$/.test(event.key)) {
    const tile = root.querySelector<HTMLAnchorElement>(`.tiles:not(.tiles--small) a[data-shortcut="${event.key}"]`);
    if (tile) {
      event.preventDefault();
      tile.click();
    }
  }
});

// ---- a new UTC day while the home screen is open

function checkRollover(): void {
  if (homeDay && utcDay(app.now()) !== homeDay) {
    rolledOver = true;
    // The list of published days may have grown since this tab was opened.
    resetData();
    void render(false);
  }
}

window.setInterval(checkRollover, 15_000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkRollover();
});

// ---- "How it works" lives in the page footer; open it when it is asked for

function openHowItWorks(): void {
  const how = document.getElementById('how');
  if (how instanceof HTMLDetailsElement) how.open = true;
}

document.addEventListener('click', (event) => {
  if (event.target instanceof Element && event.target.closest('a[href="#how"]')) openHowItWorks();
});
window.addEventListener('hashchange', () => {
  if (window.location.hash === '#how') openHowItWorks();
});
if (window.location.hash === '#how') openHowItWorks();

void render(false);
