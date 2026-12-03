import type { League } from './catalog';
import { formatNumber } from './format';
import { LINE_STATS, lineLabel, type LineKind, type PersonSeason } from './people';

/**
 * Stat Line: a player's season, numbers only. Name him in six guesses; every
 * miss opens one more clue: another season, his position, his team, where he
 * went to school or was born, his draft, and last his initials.
 */
export const STATLINE_GUESSES = 6;

export interface StatLinePuzzle {
  league: League;
  /** Index into StatLineSet.names[league]. */
  answer: number;
  kind: LineKind;
  position: string;
  /** The season shown first, then the one the first clue opens. */
  seasons: PersonSeason[];
  college?: string;
  highSchool?: true;
  born?: string;
  draft?: { year: number; round: number; pick: number; team: string };
  /** Seasons on file, first and last, as labels. */
  career: [string, string];
}

export interface StatLineSet {
  v: 1;
  id: string;
  sources: Record<string, { name: string; url: string; license: string }>;
  /** Every name that can be typed, per league in the pick, sorted. */
  names: Partial<Record<League, string[]>>;
  puzzles: StatLinePuzzle[];
}

export type StatClue =
  | { kind: 'season'; season: PersonSeason }
  | { kind: 'position'; text: string }
  | { kind: 'team'; text: string }
  | { kind: 'school'; text: string }
  | { kind: 'born'; text: string }
  | { kind: 'draft'; text: string }
  | { kind: 'career'; text: string }
  | { kind: 'initials'; text: string };

export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => /^[A-Za-zÀ-ÿ]/.test(word) && !/^(Jr|Sr|II|III|IV)\.?$/.test(word))
    .map((word) => `${word.charAt(0).toUpperCase()}.`)
    .join(' ');
}

function ordinalRound(round: number): string {
  return ['', '1st', '2nd', '3rd'][round] ?? `${round}th`;
}

/**
 * The clues a miss opens, in order: five of them, initials always last. A
 * clue the sources have nothing for is skipped and the next one moves up.
 */
export function statClues(puzzle: StatLinePuzzle, name: string): StatClue[] {
  const head = puzzle.seasons[0] as PersonSeason;
  const out: StatClue[] = [];
  if (puzzle.seasons[1]) out.push({ kind: 'season', season: puzzle.seasons[1] });
  if (puzzle.position) out.push({ kind: 'position', text: puzzle.position });
  if (head.teams.length > 0) out.push({ kind: 'team', text: `${head.teams.join(' and ')} that season` });
  if (puzzle.college) out.push({ kind: 'school', text: puzzle.highSchool ? `Came to the NBA from ${puzzle.college}` : puzzle.league === 'nba' ? `Before the NBA: ${puzzle.college}` : `College: ${puzzle.college}` });
  if (puzzle.born) out.push({ kind: 'born', text: `Born in ${puzzle.born}` });
  if (puzzle.draft) out.push({ kind: 'draft', text: `Drafted ${puzzle.draft.year}, ${ordinalRound(puzzle.draft.round)} round (pick ${puzzle.draft.pick}), by the ${puzzle.draft.team}` });
  out.push({ kind: 'career', text: puzzle.career[0] === puzzle.career[1] ? `On file for ${puzzle.career[0]} only` : `Seasons on file: ${puzzle.career[0]} to ${puzzle.career[1]}` });
  return [...out.slice(0, STATLINE_GUESSES - 2), { kind: 'initials', text: initialsOf(name) }];
}

/** "79 GP · 2,375 PTS · 430 REB · 527 AST · 402 3PM" as label/value pairs, in order. */
export function lineCells(kind: LineKind, season: PersonSeason): Array<{ label: string; value: string }> {
  return LINE_STATS[kind].map((stat) => ({ label: lineLabel(kind, stat), value: formatNumber(season.line[stat] ?? 0) }));
}

export interface StatLineGame {
  day: string;
  puzzle: StatLinePuzzle;
  /** Name indexes guessed, in order. */
  guesses: number[];
}

export function newStatLine(day: string, puzzle: StatLinePuzzle, saved: { guesses?: unknown } | null = null): StatLineGame {
  const game: StatLineGame = { day, puzzle, guesses: [] };
  for (const guess of Array.isArray(saved?.guesses) ? saved.guesses : []) if (Number.isInteger(guess)) guessStatLine(game, guess as number);
  return game;
}

export function statSolved(game: StatLineGame): boolean {
  return game.guesses.includes(game.puzzle.answer);
}

export function statOver(game: StatLineGame): boolean {
  return statSolved(game) || game.guesses.length >= STATLINE_GUESSES;
}

/** 'solved', 'miss', 'lost', or 'repeat' for a name already tried. */
export function guessStatLine(game: StatLineGame, name: number): 'solved' | 'miss' | 'lost' | 'repeat' | 'ignored' {
  if (statOver(game)) return 'ignored';
  if (game.guesses.includes(name)) return 'repeat';
  game.guesses.push(name);
  if (name === game.puzzle.answer) return 'solved';
  return game.guesses.length >= STATLINE_GUESSES ? 'lost' : 'miss';
}

/** How many clues are open: one per miss. */
export function cluesShown(game: StatLineGame): number {
  const misses = game.guesses.filter((guess) => guess !== game.puzzle.answer).length;
  return Math.min(misses, STATLINE_GUESSES - 1);
}

/** 6 for the first guess, down to 1 for the sixth; 0 if not solved. */
export function statScore(game: StatLineGame): number {
  return statSolved(game) ? STATLINE_GUESSES + 1 - game.guesses.length : 0;
}
