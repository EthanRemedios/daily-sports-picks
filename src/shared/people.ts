import type { League } from './catalog';

/**
 * Who a player is beyond one stat: every season's line, and what the open
 * sources say about him off the field. Built by `npm run content:people` for
 * every player in the fact pool. Nothing here is written by hand.
 */

/** The numbers in a season line, per league (NFL: per position group). */
export const LINE_STATS = {
  // Plus/minus summed from box scores does not always match the official figure, so it is left out.
  nhl: ['gp', 'goals', 'assists', 'points'],
  nba: ['gp', 'points', 'rebounds', 'assists', 'threes'],
  qb: ['gp', 'passYds', 'passTd', 'int', 'rushYds'],
  rb: ['gp', 'carries', 'rushYds', 'rushTd', 'receptions'],
  wr: ['gp', 'receptions', 'recYds', 'recTd', 'targets'],
} as const;
export type LineKind = keyof typeof LINE_STATS;

export const LINE_LABEL: Record<string, string> = {
  gp: 'GP',
  goals: 'G',
  assists: 'A',
  points: 'PTS',
  rebounds: 'REB',
  threes: '3PM',
  passYds: 'Pass yds',
  passTd: 'Pass TD',
  int: 'INT',
  rushYds: 'Rush yds',
  carries: 'Carries',
  rushTd: 'Rush TD',
  receptions: 'Rec',
  recYds: 'Rec yds',
  recTd: 'Rec TD',
  targets: 'Targets',
};

/** Hockey writes G, A and P; basketball writes PTS and AST. */
export function lineLabel(kind: LineKind, stat: string): string {
  if (kind === 'nhl' && stat === 'points') return 'P';
  if (kind === 'nba' && stat === 'assists') return 'AST';
  return LINE_LABEL[stat] ?? stat;
}

export interface PersonSeason {
  season: number;
  seasonLabel: string;
  seasonNote?: string;
  /** Team names, in order. */
  teams: string[];
  line: Record<string, number>;
}

export interface Person {
  league: League;
  id: string;
  name: string;
  /** "Center", "Point guard", "Quarterback"… */
  position: string;
  kind: LineKind;
  /** NFL: college. NBA: the school or club the league lists before the NBA. */
  college?: string;
  /** True when `college` is a high school (NBA players who came straight from one). */
  highSchool?: true;
  /** "Moscow, Russia". */
  born?: string;
  /** Country of birth, in full. */
  country?: string;
  /** NFL only. */
  draft?: { year: number; round: number; pick: number; team: string };
  seasons: PersonSeason[];
}

export interface PeopleFile {
  v: 1;
  league: League;
  sources: Record<string, { name: string; url: string; license: string; retrieved: string }>;
  people: Person[];
}
