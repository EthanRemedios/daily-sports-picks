import { isRoundId, type RoundId } from './shared/catalog';
import { isDay } from './shared/dates';

/**
 * The whole site is one page. Where you are is in the query string:
 *
 *   /                              today's lineup
 *   /?day=2026-12-01               one day's four rounds
 *   /?day=2026-12-01&round=nba     one round (the challenge link people share)
 *   /?view=archive                 every published day so far
 */
export type Route =
  | { view: 'home' }
  | { view: 'day'; day: string }
  | { view: 'round'; day: string; round: RoundId; pinned: boolean }
  | { view: 'archive' }
  | { view: 'invalid'; reason: 'day' | 'round'; value: string };

/**
 * @param search  location.search, with or without the leading "?"
 * @param today   current UTC day, used only for a round link that has no day
 */
export function parseRoute(search: string, today: string): Route {
  const params = new URLSearchParams(search);
  const day = params.get('day');
  const round = params.get('round');

  if (day !== null && !isDay(day)) return { view: 'invalid', reason: 'day', value: day };
  if (round !== null && !isRoundId(round)) return { view: 'invalid', reason: 'round', value: round };

  if (round !== null) {
    // A round link without a day means "today", fixed the moment it is opened.
    return { view: 'round', day: day ?? today, round: round as RoundId, pinned: day !== null };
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

export const ARCHIVE_SEARCH = '?view=archive';
export const HOME_SEARCH = '';

/** The exact link to share for a round: same origin and path, only day and round in the query. */
export function challengeUrl(pageUrl: string, day: string, round: RoundId): string {
  try {
    const url = new URL(pageUrl);
    url.search = roundSearch(day, round);
    url.hash = '';
    return url.toString();
  } catch {
    // An embedded page may have no usable address of its own. The query still identifies the round.
    return roundSearch(day, round);
  }
}
