import './styles.css';
import { LoadError, loadDay, loadIndex, resetData } from './data';
import { h } from './dom';
import { parseRoute, roundSearch } from './router';
import { ROUND_NAME, type RoundId } from './shared/catalog';
import { formatDayShort, utcDay } from './shared/dates';
import { choiceCount } from './shared/evaluate';
import type { DayIndex, DayManifest, Question } from './shared/types';
import { SITE_NAME } from './share';
import { advance, answer, currentQuestion, isFinished, startAttempt, type Attempt } from './state';
import { archiveView } from './views/archive';
import { noticeView, type App } from './views/common';
import { lineupView } from './views/lineup';
import { resultView } from './views/result';
import { announcement, roundView, type RoundHandlers } from './views/round';

const root = document.getElementById('app') as HTMLElement;
const announcer = document.getElementById('announcer') as HTMLElement;

/** Where we are. Kept in memory as well as in the address bar, in case the page cannot rewrite its address. */
let search = window.location.search;
/** Guards against a slow load finishing after the person has already moved on. */
let renderToken = 0;
/** The day the home screen is currently showing, or null on any other screen. */
let homeDay: string | null = null;
let rolledOver = false;
let active: { attempt: Attempt; manifest: DayManifest; today: string } | null = null;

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

async function render(focus: boolean): Promise<void> {
  const token = (renderToken += 1);
  const today = utcDay(app.now());
  const route = parseRoute(search, today);
  const justRolledOver = rolledOver;
  rolledOver = false;
  homeDay = null;
  active = null;

  let index: DayIndex;
  try {
    index = await loadIndex();
  } catch (error) {
    if (token !== renderToken) return;
    const reason = error instanceof LoadError ? error.message : 'Something went wrong.';
    mount(
      noticeView({ title: 'The lineup did not load', body: [`${reason} Check your connection and try again.`], today, action: retryButton() }),
      'Not loaded',
      focus,
    );
    return;
  }
  if (token !== renderToken) return;

  if (route.view === 'invalid') {
    const body =
      route.reason === 'day'
        ? `“${route.value}” is not a date. A lineup link uses a day like ${today}.`
        : `“${route.value}” is not a round. The rounds are nhl, nba, nfl and mixed.`;
    mount(noticeView({ title: 'That link does not match a lineup', body: [body], published: index.days, today }), 'Link not recognized', focus);
    return;
  }

  if (route.view === 'archive') {
    mount(archiveView(index.days, today), 'Earlier lineups', focus);
    return;
  }

  if (route.view === 'home') {
    if (!index.days.includes(today)) {
      const last = index.days.at(-1);
      const title = !last || today > last ? 'Today’s lineup is not published yet' : 'No lineup today';
      mount(
        noticeView({
          title,
          body: [`${coverageSentence(index)} Earlier lineups are still open.`],
          published: index.days,
          today,
          action: null,
        }),
        SITE_NAME,
        focus,
      );
      return;
    }
    homeDay = today;
    mount(lineupView({ day: today, today, home: true, justRolledOver, app }), SITE_NAME, focus);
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
    mount(lineupView({ day: route.day, today, home: route.day === today, app }), `Lineup for ${formatDayShort(route.day)}`, focus);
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
    if (token !== renderToken) return;
    const reason = error instanceof LoadError ? error.message : 'Something went wrong.';
    mount(
      noticeView({ title: 'The lineup did not load', body: [`${reason} Check your connection and try again.`], today, action: retryButton() }),
      'Not loaded',
      focus,
    );
    return;
  }
  if (token !== renderToken) return;

  const attempt = startAttempt(route.day, route.round, manifest.rounds[route.round]);
  active = { attempt, manifest, today };
  drawRound(focus);
}

function roundTitle(round: RoundId, day: string): string {
  return `${ROUND_NAME[round]} round, ${formatDayShort(day)}`;
}

const handlers: RoundHandlers = {
  choose(choice) {
    if (!active) return;
    const { attempt } = active;
    const question = currentQuestion(attempt);
    if (!question || !answer(attempt, choice, app.now())) return;
    drawRound(false);
    announcer.textContent = announcement(question, choice);
    const next = root.querySelector<HTMLElement>('[data-next]');
    next?.focus({ preventScroll: true });
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.querySelector('.reveal')?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  },
  next() {
    if (!active || !advance(active.attempt, app.now())) return;
    announcer.textContent = '';
    drawRound(true);
    window.scrollTo(0, 0);
  },
};

function drawRound(focus: boolean): void {
  if (!active) return;
  const { attempt, manifest, today } = active;
  const title = roundTitle(attempt.round, attempt.day);
  if (isFinished(attempt)) mount(resultView(attempt, today, app), `Your score, ${title}`, focus);
  else mount(roundView(attempt, manifest, today, handlers), title, focus);
}

// ---- navigation inside the site

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-nav]') : null;
  if (!link) return;
  event.preventDefault();
  // The home screen promises today's lineup. If the UTC day changed while it
  // sat open, show the new lineup instead of quietly starting yesterday's round.
  if (homeDay && utcDay(app.now()) !== homeDay && link.matches('.tile')) {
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

  if (active && !isFinished(active.attempt)) {
    const { attempt } = active;
    const question = currentQuestion(attempt) as Question;
    if (!attempt.revealed) {
      let choice = -1;
      if (/^[1-3]$/.test(event.key)) choice = Number(event.key) - 1;
      else if (question.mechanic === 'line' && event.key === 'ArrowUp') choice = 0;
      else if (question.mechanic === 'line' && event.key === 'ArrowDown') choice = 1;
      if (choice >= 0 && choice < choiceCount(question)) {
        event.preventDefault();
        handlers.choose(choice);
      }
    } else if (event.key === 'ArrowRight' || event.key === 'n' || event.key === 'N') {
      event.preventDefault();
      handlers.next();
    }
    return;
  }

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
