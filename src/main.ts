import './styles.css';
import { LoadError, loadDay, loadExtras, loadIndex, resetData } from './data';
import { h } from './dom';
import { factsShown } from './modes/deck';
import { subjectsOf } from './shared/keys';
import { MODE_NAME, modeSearch, parseRoute, roundSearch, type ModeId, type Route } from './router';
import { openBlitz } from './screens/blitz';
import { openImposter } from './screens/imposter';
import { openMystery, openMysteryPicker } from './screens/mystery';
import { openRound } from './screens/round';
import { openStreak } from './screens/streak';
import type { Screen, Stage } from './screens/types';
import { formatDayShort, utcDay } from './shared/dates';
import { extrasFor, type ArcadePool, type MysterySet, type PartySet } from './shared/extras';
import type { DayIndex, DayManifest } from './shared/types';
import { SITE_NAME } from './share';
import { archiveView } from './views/archive';
import { noticeView, type App } from './views/common';
import { lineupView } from './views/lineup';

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

function mount(node: HTMLElement, title: string, focus: boolean): void {
  root.replaceChildren(node);
  document.title = title === SITE_NAME ? SITE_NAME : `${title} | ${SITE_NAME}`;
  if (focus) root.querySelector<HTMLElement>('[data-focus]')?.focus({ preventScroll: true });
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

function coverageSentence(index: DayIndex): string {
  const first = index.days[0];
  const last = index.days.at(-1);
  if (!first || !last) return 'No lineups have been published yet.';
  return `Lineups are published from ${formatDayShort(first)} through ${formatDayShort(last)}.`;
}

/** Why a day cannot be played, or null when it can. */
function dayProblem(day: string, today: string, index: DayIndex): { title: string; body: string[] } | null {
  if (!index.days.includes(day)) {
    return {
      title: `No lineup for ${formatDayShort(day)}`,
      body: [`That date is outside what has been published. ${coverageSentence(index)}`],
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

const INVALID: Record<'day' | 'round' | 'mode' | 'league', (value: string, today: string) => string> = {
  day: (value, today) => `“${value}” is not a date. A lineup link uses a day like ${today}.`,
  round: (value) => `“${value}” is not a round. The rounds are nhl, nba, nfl and mixed.`,
  mode: (value) => `“${value}” is not a game mode. The modes are streak, blitz, mystery and imposter.`,
  league: (value) => `“${value}” is not a league. The leagues are nhl, nba and nfl.`,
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
  try {
    index = await loadIndex();
  } catch (error) {
    if (token === renderToken) loadFailure(error, today, focus);
    return;
  }
  if (token !== renderToken) return;

  if (route.view === 'invalid') {
    mount(noticeView({ title: 'That link does not match a lineup', body: [INVALID[route.reason](route.value, today)], published: index.days, today }), 'Link not recognized', focus);
    return;
  }

  if (route.view === 'archive') {
    mount(archiveView(index.days, today), 'Earlier lineups', focus);
    return;
  }

  if (route.view === 'mode') {
    await renderMode(route, index, today, token, focus);
    return;
  }

  if (route.view === 'home') {
    const arcade = extrasFor(index.extras, today) !== null;
    if (!index.days.includes(today)) {
      const last = index.days.at(-1);
      const title = !last || today > last ? 'Today’s lineup is not published yet' : 'No lineup today';
      mount(noticeView({ title, body: [`${coverageSentence(index)} Earlier lineups are still open.`], published: index.days, today, action: null }), SITE_NAME, focus);
      return;
    }
    homeDay = today;
    mount(lineupView({ day: today, today, home: true, justRolledOver, arcade, app }), SITE_NAME, focus);
    // Fetch today's questions now, so tapping a round shows question one at once.
    void loadDay(today).catch(() => undefined);
    return;
  }

  const problem = dayProblem(route.day, today, index);
  if (problem) {
    mount(noticeView({ ...problem, published: index.days, today }), problem.title, focus);
    return;
  }

  if (route.view === 'day') {
    const home = route.day === today;
    mount(lineupView({ day: route.day, today, home, arcade: home && extrasFor(index.extras, today) !== null, app }), `Lineup for ${formatDayShort(route.day)}`, focus);
    void loadDay(route.day).catch(() => undefined);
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

/** The arcade modes. Each loads only the one file it needs. */
async function renderMode(route: Extract<Route, { view: 'mode' }>, index: DayIndex, today: string, token: number, focus: boolean): Promise<void> {
  const name = MODE_NAME[route.mode];

  if (route.mode === 'imposter') {
    const ref = extrasFor(index.extras, today);
    if (!ref) {
      mount(noticeView({ title: `${name} is not available yet`, body: ['This game has not been published on this site.'], today }), name, focus);
      return;
    }
    try {
      const words = await loadExtras<PartySet>(ref.id, 'party');
      if (token === renderToken) current = openImposter(stage(today), words, focus);
    } catch (error) {
      if (token === renderToken) loadFailure(error, today, focus);
    }
    return;
  }

  if (route.day > today) {
    mount(
      noticeView({ title: `This ${name} opens ${formatDayShort(route.day)}`, body: ['Every daily game opens at 00:00 UTC on its date, for everyone at the same moment.'], published: index.days, today }),
      name,
      focus,
    );
    return;
  }
  const ref = extrasFor(index.extras, route.day);
  if (!ref) {
    mount(noticeView({ title: `No ${name} for ${formatDayShort(route.day)}`, body: ['That date is from before this game was added.'], published: index.days, today }), name, focus);
    return;
  }
  // Fixed for as long as the game is on screen, exactly like a round.
  if (!route.pinned) go(modeSearch(route.mode as ModeId, route.day, route.league), true);

  try {
    if (route.mode === 'mystery') {
      if (!route.league) {
        current = openMysteryPicker(stage(today), route.day, focus);
        return;
      }
      // The day's player is never someone who is in that day's daily rounds.
      const league = route.league;
      const [set, manifest] = await Promise.all([loadExtras<MysterySet>(ref.id, 'mystery'), index.days.includes(route.day) ? loadDay(route.day) : Promise.resolve(null)]);
      if (token !== renderToken) return;
      const inRounds = new Set(
        manifest
          ? Object.values(manifest.rounds)
              .flat()
              .filter((question) => question.league === league)
              .flatMap((question) => subjectsOf(question).map((subject) => subject.id))
          : [],
      );
      current = openMystery(stage(today), set, ref.from, league, route.day, inRounds, focus);
      return;
    }
    // Sudden Death and Blitz never deal a total that is in that day's daily rounds.
    const [pool, manifest] = await Promise.all([
      loadExtras<ArcadePool>(ref.id, 'arcade'),
      index.days.includes(route.day) ? loadDay(route.day) : Promise.resolve(null),
    ]);
    if (token !== renderToken) return;
    const exclude = manifest ? factsShown(Object.values(manifest.rounds).flat()) : new Set<string>();
    current = route.mode === 'streak' ? openStreak(stage(today), pool, route.day, exclude, focus) : openBlitz(stage(today), pool, route.day, exclude, focus);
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
