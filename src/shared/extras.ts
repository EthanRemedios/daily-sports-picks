import type { League } from './catalog';
import type { Question, SourceRef } from './types';

/**
 * Shapes of the files behind the arcade modes. Like day files, a published
 * version never changes; a newer version takes over from a given date.
 */

/** Listed in data/index.json: which version of the extras applies from which UTC day. */
export interface ExtrasRef {
  id: string;
  from: string;
}

/** Latest version whose start date is on or before `day`, or null if none applies yet. */
export function extrasFor(refs: readonly ExtrasRef[] | undefined, day: string): ExtrasRef | null {
  let found: ExtrasRef | null = null;
  for (const ref of refs ?? []) {
    if (ref.from <= day && (!found || ref.from >= found.from)) found = ref;
  }
  return found;
}

/** Questions for Sudden Death and Blitz. Same shape as daily questions. */
export interface ArcadePool {
  v: 1;
  id: string;
  sources: Record<string, SourceRef>;
  questions: Question[];
}

export type TeamsNote = 'all' | 'some-split' | 'season-end';

/** Everything a Mystery Player clue can say, each value taken from the fact records. */
export interface MysteryPlayer {
  id: string;
  name: string;
  /** "S. C." */
  initials: string;
  /** "Forward", "Guard", "Quarterback" … */
  position: string;
  /** Season labels of the first and last season he appears among the leaders kept here. */
  first: string;
  last: string;
  /** How many seasons he appears in. */
  seasons: number;
  /** Team names in order of first appearance. */
  teams: string[];
  /** 'all': every team of those seasons. 'some-split': a traded season's teams are not listed. 'season-end': the team at the end of each season. */
  teamsNote: TeamsNote;
  /** His best season here: the season of his highest finish, with every total recorded for it. */
  best: { season: string; line: Array<{ stat: string; value: number }> };
  /** Stats in which he led (or tied for the lead of) the players counted here, and how many times. */
  leads: Array<{ stat: string; times: number }>;
  /** Key into MysterySet.sources. */
  source: string;
}

export interface MysteryLeague {
  /** Every name that can be typed as a guess, sorted. */
  names: Array<{ id: string; name: string }>;
  /** The players who can be the mystery, in daily order. */
  players: MysteryPlayer[];
}

export interface MysterySet {
  v: 1;
  id: string;
  sources: Record<string, SourceRef>;
  leagues: Record<League, MysteryLeague>;
}

export type PartyGroup = League | 'teams' | 'talk';

export interface PartyWord {
  /** What everyone except the imposter sees. */
  word: string;
  /** What an imposter sees instead: enough to bluff, not enough to know. */
  hint: string;
  group: PartyGroup;
}

export interface PartySet {
  v: 1;
  id: string;
  words: PartyWord[];
}

/** Every file in one published version: the arcade data, then the five daily games (see games.ts). */
export const EXTRAS_FILES = ['arcade', 'mystery', 'party', 'cuts', 'squads', 'rank', 'bust', 'nameplate'] as const;
export type ExtrasFile = (typeof EXTRAS_FILES)[number];

/** "Jimmy Butler III" -> "J. B.", "Amon-Ra St. Brown" -> "A. S.", "T.J. Watt" -> "T. W." */
export function initialsOf(name: string): string {
  const suffixes = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v']);
  const parts = name.trim().split(/\s+/).filter((part) => !suffixes.has(part.toLowerCase()));
  const first = parts[0] ?? '';
  const second = parts[1] ?? '';
  const letter = (part: string): string => (part.match(/\p{L}/u)?.[0] ?? '').toUpperCase();
  return [letter(first), letter(second)].filter(Boolean).map((initial) => `${initial}.`).join(' ');
}
