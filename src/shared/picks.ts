import { LEAGUES, LEAGUE_INFO, isLeague, type League } from './catalog';
import { isDay } from './dates';

/**
 * A daily game is played with a pick: a league (or all three) and a span of
 * seasons. Every pick has its own list of puzzles, so everyone who makes the
 * same pick on the same day gets the same puzzle, and the scores compare.
 */
export const PICK_LEAGUES = ['all', ...LEAGUES] as const;
export const PICK_SPANS = ['all', '10', '5'] as const;
export type PickLeague = (typeof PICK_LEAGUES)[number];
export type PickSpan = (typeof PICK_SPANS)[number];

export interface Pick {
  league: PickLeague;
  span: PickSpan;
}

export const DEFAULT_PICK: Pick = { league: 'all', span: 'all' };

export function isPickLeague(value: unknown): value is PickLeague {
  return value === 'all' || isLeague(value);
}

export function isPickSpan(value: unknown): value is PickSpan {
  return typeof value === 'string' && (PICK_SPANS as readonly string[]).includes(value);
}

/** "nhl-5": the name of a pick's puzzle file. */
export function pickKey(pick: Pick): string {
  return `${pick.league}-${pick.span}`;
}

export function parsePickKey(key: string): Pick | null {
  const [league, span] = key.split('-');
  return isPickLeague(league) && isPickSpan(span) ? { league, span } : null;
}

/** Every pick, in the order they are listed. */
export const ALL_PICKS: readonly Pick[] = PICK_LEAGUES.flatMap((league) => PICK_SPANS.map((span) => ({ league, span })));

export function samePick(x: Pick, y: Pick): boolean {
  return x.league === y.league && x.span === y.span;
}

/** The leagues a pick covers. */
export function pickLeagues(pick: Pick): League[] {
  return pick.league === 'all' ? [...LEAGUES] : [pick.league];
}

/** The id a game's results are saved under. The default pick keeps the plain name. */
export function pickedId(mode: string, pick: Pick): string {
  return samePick(pick, DEFAULT_PICK) ? mode : `${mode}@${pickKey(pick)}`;
}

/** The mode and pick behind a saved id, or null when it is not a daily game played with a pick. */
export function splitPickedId(id: string): { mode: string; pick: Pick } | null {
  const [mode, key] = id.split('@');
  if (!mode) return null;
  if (key === undefined) return { mode, pick: DEFAULT_PICK };
  const pick = parsePickKey(key);
  return pick ? { mode, pick } : null;
}

export const LEAGUE_CHIP: Record<PickLeague, string> = { all: 'All', nhl: LEAGUE_INFO.nhl.name, nba: LEAGUE_INFO.nba.name, nfl: LEAGUE_INFO.nfl.name };
export const SPAN_CHIP: Record<PickSpan, string> = { all: 'All years', '10': 'Last 10', '5': 'Last 5' };

/** "NHL, last 5 seasons" or "All leagues, every season". */
export function pickLabel(pick: Pick): string {
  const league = pick.league === 'all' ? 'All leagues' : LEAGUE_INFO[pick.league].name;
  const span = pick.span === 'all' ? 'every season' : `last ${pick.span} seasons`;
  return `${league}, ${span}`;
}

/** The short form for a share card or a heading: "NHL · Last 5". Empty for the default pick. */
export function pickTag(pick: Pick): string {
  if (samePick(pick, DEFAULT_PICK)) return '';
  return [pick.league === 'all' ? null : LEAGUE_INFO[pick.league].name, pick.span === 'all' ? null : `Last ${pick.span}`].filter(Boolean).join(' · ');
}

/** The seasons a span covers in one league, given the latest season on file. */
export function spanStart(span: PickSpan, latest: number): number {
  return span === 'all' ? Number.NEGATIVE_INFINITY : latest - Number(span) + 1;
}

/** A published version of the daily-game lists: applies from its day until the next version. */
export interface DailyRef {
  id: string;
  from: string;
  /** Latest season per league the lists were built from. */
  through: Record<League, number>;
}

export interface DailyIndex {
  v: 1;
  versions: DailyRef[];
}

export function dailyFor(refs: readonly DailyRef[] | undefined, day: string): DailyRef | null {
  let found: DailyRef | null = null;
  for (const ref of refs ?? []) {
    if (isDay(ref.from) && ref.from <= day && (!found || ref.from >= found.from)) found = ref;
  }
  return found;
}

/** The first day any daily games are published for, or null when there are none. */
export function firstDailyDay(refs: readonly DailyRef[] | undefined): string | null {
  return (refs ?? []).map((ref) => ref.from).sort()[0] ?? null;
}
