import { isLeague, isRoundId, type League, type RoundId } from './shared/catalog';
import { isDay } from './shared/dates';

/**
 * The whole site is one page. Where you are is in the query string:
 *
 *   /                              today's lineup and the arcade
 *   /?day=2026-12-01               one day's four rounds
 *   /?day=2026-12-01&round=nba     one round (the challenge link people share)
 *   /?mode=streak&day=2026-12-01   an arcade mode with that day's deck
 *   /?mode=mystery&league=nba      Mystery Player for one league
 *   /?mode=imposter                the party game
 *   /?view=archive                 every published day so far
 */
export const MODES = ['streak', 'blitz', 'mystery', 'imposter'] as const;
export type ModeId = (typeof MODES)[number];

export const MODE_NAME: Record<ModeId, string> = {
  streak: 'Sudden Death',
  blitz: 'Blitz',
  mystery: 'Mystery Player',
  imposter: 'Imposter',
};

export function isModeId(value: unknown): value is ModeId {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

export type Route =
  | { view: 'home' }
  | { view: 'day'; day: string }
  | { view: 'round'; day: string; round: RoundId; pinned: boolean }
  | { view: 'mode'; mode: ModeId; day: string; pinned: boolean; league: League | null }
  | { view: 'archive' }
  | { view: 'invalid'; reason: 'day' | 'round' | 'mode' | 'league'; value: string };

/**
 * @param search  location.search, with or without the leading "?"
 * @param today   current UTC day, used only for a link that has no day
 */
export function parseRoute(search: string, today: string): Route {
  const params = new URLSearchParams(search);
  const day = params.get('day');
  const round = params.get('round');
  const mode = params.get('mode');
  const league = params.get('league');

  if (day !== null && !isDay(day)) return { view: 'invalid', reason: 'day', value: day };
  if (round !== null && !isRoundId(round)) return { view: 'invalid', reason: 'round', value: round };
  if (mode !== null && !isModeId(mode)) return { view: 'invalid', reason: 'mode', value: mode };
  if (mode !== null && league !== null && !isLeague(league)) return { view: 'invalid', reason: 'league', value: league };

  if (round !== null) {
    // A round link without a day means "today", fixed the moment it is opened.
    return { view: 'round', day: day ?? today, round: round as RoundId, pinned: day !== null };
  }
  if (mode !== null) {
    return { view: 'mode', mode: mode as ModeId, day: day ?? today, pinned: day !== null, league: mode === 'mystery' ? (league as League | null) : null };
  }
  if (day !== null) return { view: 'day', day };
  if (params.get('view') === 'archive') return { view: 'archive' };
  return { view: 'home' };
}

export function roundSearch(day: string, round: RoundId): string {
  return `?day=${day}&round=${round}`;
}

export function daySearch(day: string): string {
  return `?day=${day}`;
}

/** The party game has no day: it is the same game every day. */
export function modeSearch(mode: ModeId, day?: string | null, league?: League | null): string {
  const parts = [`mode=${mode}`];
  if (mode === 'mystery' && league) parts.push(`league=${league}`);
  if (day && mode !== 'imposter') parts.push(`day=${day}`);
  return `?${parts.join('&')}`;
}

export const ARCHIVE_SEARCH = '?view=archive';
export const HOME_SEARCH = '';

function withSearch(pageUrl: string, search: string): string {
  try {
    const url = new URL(pageUrl);
    url.search = search;
    url.hash = '';
    return url.toString();
  } catch {
    // An embedded page may have no usable address of its own. The query still identifies the game.
    return search;
  }
}

/** The exact link to share for a round: same origin and path, only day and round in the query. */
export function challengeUrl(pageUrl: string, day: string, round: RoundId): string {
  return withSearch(pageUrl, roundSearch(day, round));
}

/** The exact link to share for an arcade run. */
export function modeChallengeUrl(pageUrl: string, mode: ModeId, day: string, league?: League | null): string {
  return withSearch(pageUrl, modeSearch(mode, day, league));
}
