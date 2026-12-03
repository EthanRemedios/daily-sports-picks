import { isLeague, isRoundId, type League, type RoundId } from './shared/catalog';
import { isDay } from './shared/dates';
import { isPickLeague, isPickSpan, type Pick } from './shared/picks';

/**
 * The whole site is one page. Where you are is in the query string:
 *
 *   /                              today's lineup and everything else to play
 *   /?day=2026-12-01               one day's four rounds
 *   /?day=2026-12-01&round=nba     one round (the challenge link people share)
 *   /?mode=squads&day=2026-12-01&league=nhl&span=5
 *                                  a daily game with a pick (league: all, nhl, nba, nfl;
 *                                  span: all, 10 or 5 seasons); without them, the last pick
 *   /?mode=blitz&day=2026-12-01    an arcade mode with that day's deck
 *   /?mode=mystery&league=nba      Mystery Player for one league
 *   /?mode=special&day=2026-12-01  that day's themed round
 *   /?mode=pack&pack=throwback     a themed pack; add &set=2 for one of its sets
 *   /?view=packs                   every pack
 *   /?mode=imposter                a party game (no date: the same game every day)
 *   /?view=archive                 every published day so far
 *   /?view=records                 streak and records kept on this device
 */
export const DAILY_MODES = ['cuts', 'squads', 'rank', 'bust', 'nameplate'] as const;
export const ARCADE_MODES = ['streak', 'blitz', 'mystery'] as const;
export const PARTY_MODES = ['imposter', 'closest'] as const;
export const MODES = [...ARCADE_MODES, ...PARTY_MODES, ...DAILY_MODES, 'special', 'pack'] as const;
export type ModeId = (typeof MODES)[number];
export type DailyModeId = (typeof DAILY_MODES)[number];

export const MODE_NAME: Record<ModeId, string> = {
  streak: 'Sudden Death',
  blitz: 'Blitz',
  mystery: 'Mystery Player',
  imposter: 'Imposter',
  closest: 'Closest Wins',
  cuts: 'Deep Cuts',
  squads: 'Squads',
  rank: 'Blind Rank',
  bust: 'Bust',
  nameplate: 'Nameplate',
  special: 'Today’s Special',
  pack: 'Packs',
};

/** Modes that are the same game every day, so their links carry no date. */
const UNDATED: readonly ModeId[] = [...PARTY_MODES, 'pack'];

export function isDailyMode(mode: ModeId): mode is DailyModeId {
  return (DAILY_MODES as readonly string[]).includes(mode);
}

export function isModeId(value: unknown): value is ModeId {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

export type Route =
  | { view: 'home' }
  | { view: 'day'; day: string }
  | { view: 'round'; day: string; round: RoundId; pinned: boolean }
  | { view: 'mode'; mode: ModeId; day: string; pinned: boolean; league: League | null; pack: string | null; set: number | null; pick: Pick | null }
  | { view: 'archive' }
  | { view: 'records' }
  | { view: 'packs' }
  | { view: 'invalid'; reason: 'day' | 'round' | 'mode' | 'league' | 'span'; value: string };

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
  const span = params.get('span');
  const daily = mode !== null && isModeId(mode) && isDailyMode(mode);
  if (mode !== null && league !== null && !(daily ? isPickLeague(league) : isLeague(league))) return { view: 'invalid', reason: 'league', value: league };
  if (daily && span !== null && !isPickSpan(span)) return { view: 'invalid', reason: 'span', value: span };

  if (round !== null) {
    // A round link without a day means "today", fixed the moment it is opened.
    return { view: 'round', day: day ?? today, round: round as RoundId, pinned: day !== null };
  }
  if (mode !== null) {
    const pack = params.get('pack');
    const set = params.get('set');
    return {
      view: 'mode',
      mode: mode as ModeId,
      day: day ?? today,
      pinned: day !== null,
      league: mode === 'mystery' ? (league as League | null) : null,
      pack: mode === 'pack' && pack && /^[a-z0-9-]{1,32}$/.test(pack) ? pack : null,
      // Sets are numbered from 1 in a link.
      set: mode === 'pack' && set && /^[1-9]\d?$/.test(set) ? Number(set) : null,
      // A daily game's pick is in the link only when both halves are.
      pick: daily && isPickLeague(league) && isPickSpan(span) ? { league, span } : null,
    };
  }
  if (day !== null) return { view: 'day', day };
  if (params.get('view') === 'archive') return { view: 'archive' };
  if (params.get('view') === 'records') return { view: 'records' };
  if (params.get('view') === 'packs') return { view: 'packs' };
  return { view: 'home' };
}

export function roundSearch(day: string, round: RoundId): string {
  return `?day=${day}&round=${round}`;
}

export function daySearch(day: string): string {
  return `?day=${day}`;
}

/** Party games and packs have no day: they are the same every day. */
export function modeSearch(mode: ModeId, day?: string | null, league?: League | null, pack?: string | null, set?: number | null): string {
  const parts = [`mode=${mode}`];
  if (mode === 'mystery' && league) parts.push(`league=${league}`);
  if (mode === 'pack' && pack) parts.push(`pack=${pack}`);
  if (mode === 'pack' && pack && set) parts.push(`set=${set}`);
  if (day && !UNDATED.includes(mode)) parts.push(`day=${day}`);
  return `?${parts.join('&')}`;
}

/** A daily game with its pick: the exact puzzle, for anyone who opens the link. */
export function dailySearch(mode: DailyModeId, day: string | null, pick: Pick): string {
  return `?mode=${mode}&league=${pick.league}&span=${pick.span}${day ? `&day=${day}` : ''}`;
}

export function dailyChallengeUrl(pageUrl: string, mode: DailyModeId, day: string, pick: Pick): string {
  return withSearch(pageUrl, dailySearch(mode, day, pick));
}

export const ARCHIVE_SEARCH = '?view=archive';
export const RECORDS_SEARCH = '?view=records';
export const PACKS_SEARCH = '?view=packs';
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

/** The link to one set of a pack. */
export function packSearch(pack: string, set?: number | null): string {
  return modeSearch('pack', null, null, pack, set);
}

export function packChallengeUrl(pageUrl: string, pack: string, set: number): string {
  return withSearch(pageUrl, packSearch(pack, set));
}
