import { LEAGUES, type League } from '../shared/catalog';
import { boardKey } from '../shared/games';
import { factKeysOf, subjectsOf } from '../shared/keys';
import type { DayManifest } from '../shared/types';

/**
 * What a day's four rounds put on screen. The other daily games check against
 * it, so none of them gives away an answer from the rounds of the same date.
 */
export interface DayShown {
  /** Every single total (league|stat|scope|season|player). */
  facts: ReadonlySet<string>;
  /** Every season leaderboard a question draws on (league|stat|season). */
  boards: ReadonlySet<string>;
  /** Every player asked about, per league. */
  players: Record<League, ReadonlySet<string>>;
}

export function dayShown(manifest: DayManifest | null): DayShown {
  const facts = new Set<string>();
  const boards = new Set<string>();
  const players = Object.fromEntries(LEAGUES.map((league) => [league, new Set<string>()])) as Record<League, Set<string>>;
  for (const question of manifest ? Object.values(manifest.rounds).flat() : []) {
    for (const key of factKeysOf(question)) facts.add(key);
    boards.add(boardKey(question.league, question.stat, question.season));
    for (const subject of subjectsOf(question)) players[question.league].add(subject.id);
  }
  return { facts, boards, players };
}

/** The ids games are saved and counted under. */
export const DAILY_GAMES = ['cuts', 'squads', 'rank', 'bust', 'nameplate'] as const;
export type DailyGame = (typeof DAILY_GAMES)[number];
