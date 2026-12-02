import { surfaceArt } from '../art';
import { h, srOnly } from '../dom';
import { ARCHIVE_SEARCH, HOME_SEARCH, daySearch, roundSearch } from '../router';
import { QUESTIONS_PER_ROUND, ROUND_NAME, type RoundId } from '../shared/catalog';
import { formatDayShort } from '../shared/dates';
import { getAttempt, isFinished, results, score } from '../state';

/** What a view may ask the app to do. */
export interface App {
  /** Go to another place in the site. */
  go(search: string): void;
  /** Draw the current place again. */
  refresh(): void;
  /** The current time in milliseconds. */
  now(): number;
  /** Full address of the page, for building challenge links. */
  pageUrl(): string;
}

const TILE_COPY: Record<RoundId, string> = {
  nhl: 'Play 3 hockey questions',
  nba: 'Play 3 basketball questions',
  nfl: 'Play 3 football questions',
  mixed: 'Play 1 from each league',
};

/** Result marks carry a symbol as well as a tint, so they never rely on color. */
export function squares(hits: readonly boolean[], total: number, label: string): HTMLElement {
  const items = Array.from({ length: total }, (_, i) => {
    const hit = hits[i];
    const state = hit === undefined ? 'todo' : hit ? 'hit' : 'miss';
    const text = hit === undefined ? 'not answered' : hit ? 'correct' : 'missed';
    return h(
      'li',
      { class: `square square--${state}` },
      h('span', { 'aria-hidden': 'true' }, hit === undefined ? '' : hit ? '✓' : '✗'),
      srOnly(`Question ${i + 1}: ${text}`),
    );
  });
  return h('ol', { class: 'squares', 'aria-label': label }, ...items);
}

/** One of the four big play buttons. It is a real link, so it also works as a shareable address. */
export function roundTile(day: string, round: RoundId, options: { small?: boolean; shortcut?: number } = {}): HTMLAnchorElement {
  const attempt = getAttempt(day, round);
  let status: HTMLElement;
  if (attempt && isFinished(attempt)) {
    status = h(
      'span',
      { class: 'tile__sub tile__sub--done' },
      options.small ? `${score(attempt)} of ${QUESTIONS_PER_ROUND}` : `You got ${score(attempt)} of ${QUESTIONS_PER_ROUND}`,
      squares(results(attempt), QUESTIONS_PER_ROUND, 'Your answers'),
    );
  } else if (attempt && (attempt.index > 0 || attempt.revealed)) {
    const at = Math.min(attempt.index + 1, QUESTIONS_PER_ROUND);
    status = h('span', { class: 'tile__sub' }, options.small ? 'Continue' : `Continue at question ${at}`);
  } else {
    status = h('span', { class: 'tile__sub' }, options.small ? 'Play' : TILE_COPY[round]);
  }
  return h(
    'a',
    {
      class: options.small ? 'tile tile--small' : 'tile',
      href: roundSearch(day, round),
      'data-nav': roundSearch(day, round),
      'data-surface': round,
      'data-round': round,
      ...(options.shortcut ? { 'data-shortcut': options.shortcut } : {}),
    },
    surfaceArt(round),
    h('span', { class: 'tile__name' }, ROUND_NAME[round]),
    status,
  );
}

/** A line only people with a keyboard see (hidden on touch screens by the stylesheet). */
export function keyboardHint(text: string): HTMLElement {
  return h('p', { class: 'keys' }, text);
}

export function homeLink(text: string, className = 'link'): HTMLAnchorElement {
  // "./" is the page itself without a query, wherever the site is hosted.
  return h('a', { class: className, href: './', 'data-nav': HOME_SEARCH, 'data-home': true }, text);
}

/** Back to the lineup a round belongs to: home for today, the day page for an earlier day. */
export function lineupLink(day: string, today: string, text: string, className = 'link'): HTMLAnchorElement {
  if (day === today) return homeLink(text, className);
  return h('a', { class: className, href: daySearch(day), 'data-nav': daySearch(day) }, text);
}

export function archiveLink(text: string): HTMLAnchorElement {
  return h('a', { class: 'link', href: ARCHIVE_SEARCH, 'data-nav': ARCHIVE_SEARCH }, text);
}

/** Days that can be played right now: published and not in the future. Newest first. */
export function playableDays(published: readonly string[], today: string): string[] {
  return published.filter((day) => day <= today).reverse();
}

export function dayList(days: readonly string[], today: string): HTMLElement {
  if (days.length === 0) {
    return h('p', { class: 'note' }, 'No lineups are open yet.');
  }
  return h(
    'ol',
    { class: 'days' },
    ...days.map((day) =>
      h(
        'li',
        {},
        h(
          'a',
          { class: 'days__link', href: daySearch(day), 'data-nav': daySearch(day) },
          h('span', { class: 'days__date' }, formatDayShort(day)),
          h('span', { class: 'days__tag' }, day === today ? 'Today' : 'Play'),
        ),
      ),
    ),
  );
}

export interface NoticeOptions {
  title: string;
  body: Array<string | Node>;
  /** Shown under the message, usually the archive. */
  published?: readonly string[];
  today: string;
  /** Replaces the default "Go to today's lineup" button. Pass null for no button. */
  action?: HTMLElement | null;
}

/** A plain message with a way forward. Used for bad links, days outside coverage and load failures. */
export function noticeView(options: NoticeOptions): HTMLElement {
  const days = options.published ? playableDays(options.published, options.today) : [];
  return h(
    'section',
    { class: 'notice' },
    h('h1', { class: 'notice__title', tabindex: -1, 'data-focus': true }, options.title),
    ...options.body.map((part) => (typeof part === 'string' ? h('p', { class: 'notice__body' }, part) : part)),
    options.action === undefined ? h('p', {}, homeLink('Go to today’s lineup', 'button button--primary')) : options.action,
    options.published ? h('h2', { class: 'notice__sub' }, 'Lineups you can play now') : null,
    options.published ? dayList(days, options.today) : null,
  );
}
