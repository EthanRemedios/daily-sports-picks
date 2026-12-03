import type { League } from './catalog';
import { dayNumber } from './dates';
import type { MysteryPlayer } from './extras';
import type { SourceRef } from './types';

/**
 * Shapes of the files behind the five daily games, and the few rules that the
 * generator, the validator and the browser must agree on. Like every other
 * published file, a version of these never changes once it is out.
 *
 * Each game has a fixed list of puzzles in daily order. The puzzle for a date
 * is its place in that list, counted from the day the version took over, so
 * everyone gets the same one and nothing repeats until the list has been
 * played through.
 */

/** How many days each list runs before it starts again. */
export const GAME_CYCLE = 90;

/**
 * Where a date falls in a list of `count` items that started on `from`.
 */
export function dayOffset(day: string, from: string, count: number): number {
  if (count <= 0) throw new Error('The list is empty');
  return (((dayNumber(day) - dayNumber(from)) % count) + count) % count;
}

/**
 * The item for a date. `clashes` says whether an item would give away
 * something from that day's four rounds; when the item whose turn it is does,
 * the turn passes to the one half a list away, then onward from there. The
 * fixed order carries on unchanged the next day.
 */
export function dailyPick<T>(items: readonly T[], day: string, from: string, clashes: (item: T) => boolean = () => false): T {
  const count = items.length;
  const offset = dayOffset(day, from, count);
  const turn = items[offset] as T;
  if (!clashes(turn)) return turn;
  const half = Math.floor(count / 2);
  for (let step = 0; step < count; step += 1) {
    const stand = items[(offset + half + step) % count] as T;
    if (!clashes(stand)) return stand;
  }
  return turn;
}

/** "league|stat|season": one season's leaderboard for one stat. */
export function boardKey(league: League, stat: string, season: number): string {
  return `${league}|${stat}|${season}`;
}

// ---------------------------------------------------------------- Deep Cuts

/** One season's leaders in one stat. */
export interface CutsBoard {
  league: League;
  stat: string;
  season: number;
  seasonLabel: string;
  seasonNote?: string;
  /** Key into CutsSet.sources. */
  source: string;
  /** Every leader counted for that season, best first: [index into names[league], total]. */
  rows: Array<[number, number]>;
}

export interface CutsSet {
  v: 1;
  id: string;
  sources: Record<string, SourceRef>;
  /** Every name that can be typed, per league, sorted. Board rows point into these lists. */
  names: Record<League, string[]>;
  boards: CutsBoard[];
  /**
   * The boards in turn, one list per board shown each day: one per league, or
   * for a single-league pick one per stat. Keys are in the order shown.
   */
  order: Record<string, number[]>;
}

/** A board is the top ten, plus anyone tied with tenth. */
export const CUT_SIZE = 10;
export const CUT_TOP_POINTS = 100;

export interface CutsRow {
  name: number;
  value: number;
  /** 1 for the leader. Players level on the total share a place. */
  place: number;
  /** True when someone else has the same total. */
  tied: boolean;
  /** What naming him is worth: 10 at the top of the board, 100 at the bottom. */
  points: number;
}

function placeIn(rows: ReadonlyArray<readonly [number, number]>, value: number): number {
  return 1 + rows.filter((row) => row[1] > value).length;
}

/** The rows that are on the board, best first, with places and points. */
export function onBoard(board: CutsBoard): CutsRow[] {
  const cut = board.rows[Math.min(CUT_SIZE, board.rows.length) - 1]?.[1] ?? Number.POSITIVE_INFINITY;
  const kept = board.rows.filter((row) => row[1] >= cut);
  return kept.map(([name, value]) => ({
    name,
    value,
    place: placeIn(board.rows, value),
    tied: kept.filter((row) => row[1] === value).length > 1,
    // The deeper on the board, the more it is worth. Everyone level on a total gets the lower man's points.
    points: Math.min(CUT_TOP_POINTS, 10 * kept.filter((row) => row[1] >= value).length),
  }));
}

export type CutsOutcome =
  | { kind: 'board'; row: CutsRow }
  /** Among the leaders counted for the season, but below the board. */
  | { kind: 'near'; place: number; value: number; tied: boolean }
  /** Not among the leaders counted for that season at all. */
  | { kind: 'out' };

/** What a guess is worth. `name` is an index into the league's name list. */
export function judgeCut(board: CutsBoard, name: number): CutsOutcome {
  const row = onBoard(board).find((entry) => entry.name === name);
  if (row) return { kind: 'board', row };
  const below = board.rows.find((entry) => entry[0] === name);
  if (!below) return { kind: 'out' };
  return { kind: 'near', place: placeIn(board.rows, below[1]), value: below[1], tied: board.rows.filter((entry) => entry[1] === below[1]).length > 1 };
}

// ------------------------------------------------------------------- Squads

/**
 * Why four players belong together, in a form a program can check against the
 * fact records. The label players see is written from this.
 */
export type SquadRule =
  | { kind: 'first'; name: string }
  | { kind: 'initials' }
  | { kind: 'ending'; suffix: string }
  | { kind: 'start'; prefix: string }
  | { kind: 'double' }
  | { kind: 'length'; letters: number }
  | { kind: 'letters' }
  | { kind: 'mark'; mark: 'apostrophe' | 'hyphen' }
  | { kind: 'camel' }
  | { kind: 'word'; list: string }
  | { kind: 'role'; league: League; role: string }
  | { kind: 'leader'; league: League; stat: string }
  | { kind: 'club'; league: League; stat: string; least: number }
  | { kind: 'top'; league: League; stat: string; season: number; size: number };

export interface SquadGroup {
  label: string;
  rule: SquadRule;
  /** Exactly four names. */
  members: string[];
}

export interface SquadPuzzle {
  /** One league's players, or a mix of all three. */
  scope: League | 'mixed';
  /** Four groups, the most approachable first. */
  groups: SquadGroup[];
}

export interface SquadSet {
  v: 1;
  id: string;
  puzzles: SquadPuzzle[];
}

export const SQUAD_GROUPS = 4;
export const SQUAD_SIZE = 4;

/** Season leaderboards a grid gives something away about. */
export function squadBoards(puzzle: SquadPuzzle): string[] {
  return puzzle.groups.flatMap((group) => (group.rule.kind === 'top' ? [boardKey(group.rule.league, group.rule.stat, group.rule.season)] : []));
}

/**
 * How many ways sixteen tiles can be split into the four groups, given which
 * tiles fit which group. A fair grid has exactly one.
 */
export function countSplits(fits: ReadonlyArray<ReadonlySet<string>>, tiles: readonly string[], size = SQUAD_SIZE): number {
  const order = fits.map((set, i) => ({ set, i })).sort((x, y) => x.set.size - y.set.size);
  const walk = (at: number, left: ReadonlySet<string>): number => {
    if (at === order.length) return left.size === 0 ? 1 : 0;
    const pool = [...(order[at] as { set: ReadonlySet<string> }).set].filter((tile) => left.has(tile));
    if (pool.length < size) return 0;
    let ways = 0;
    const pick = (start: number, chosen: string[]): void => {
      if (chosen.length === size) {
        const rest = new Set(left);
        for (const tile of chosen) rest.delete(tile);
        ways += walk(at + 1, rest);
        return;
      }
      for (let i = start; i <= pool.length - (size - chosen.length); i += 1) pick(i + 1, [...chosen, pool[i] as string]);
    };
    pick(0, []);
    return ways;
  };
  return walk(0, new Set(tiles));
}

// ---------------------------------------------------- Blind Rank and Bust

/** One player's season total, as a card. */
export interface StatCard {
  /** Stable player id from the source dataset. */
  id: string;
  name: string;
  season: number;
  seasonLabel: string;
  /** Present when the season was not a full-length schedule, e.g. "48 games per team". */
  note?: string;
  value: number;
}

export interface RankPuzzle {
  league: League;
  stat: string;
  source: string;
  /** Five cards in the order they are dealt. */
  cards: StatCard[];
}

export interface RankSet {
  v: 1;
  id: string;
  sources: Record<string, SourceRef>;
  puzzles: RankPuzzle[];
}

export const RANK_CARDS = 5;

export interface BustPuzzle {
  league: League;
  stat: string;
  source: string;
  /** The number to reach without going over. Always reachable exactly. */
  target: number;
  /** Eight cards in the order they come up. */
  cards: StatCard[];
}

export interface BustSet {
  v: 1;
  id: string;
  sources: Record<string, SourceRef>;
  puzzles: BustPuzzle[];
}

export const BUST_CARDS = 8;
export const BUST_PASSES = 3;

/**
 * The best total a perfect player could finish on: the largest sum of cards
 * taken in order, never over the target, passing on at most BUST_PASSES cards
 * before the last one taken.
 */
export function bestBust(puzzle: Pick<BustPuzzle, 'target' | 'cards'>, passes = BUST_PASSES): number {
  let best = 0;
  const walk = (at: number, total: number, passed: number): void => {
    best = Math.max(best, total);
    if (at >= puzzle.cards.length) return;
    const value = (puzzle.cards[at] as StatCard).value;
    if (total + value <= puzzle.target) walk(at + 1, total + value, passed);
    if (passed < passes) walk(at + 1, total, passed + 1);
  };
  walk(0, 0, 0);
  return best;
}

// ---------------------------------------------------------------- Nameplate

/** The player behind a nameplate, with the same clue material as a mystery player. */
export interface NameplateEntry extends MysteryPlayer {
  league: League;
  /** The surname as it is spelled on the tiles: capitals, no accents. */
  answer: string;
}

export interface NameplateSet {
  v: 1;
  id: string;
  sources: Record<string, SourceRef>;
  entries: NameplateEntry[];
}

export const NAMEPLATE_MIN = 4;
export const NAMEPLATE_MAX = 8;

const SUFFIXES = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v']);

/** A name without "Jr.", "III" and the like, split into words. */
export function nameWords(name: string): string[] {
  return name
    .trim()
    .split(/\s+/)
    .filter((part) => !SUFFIXES.has(part.toLowerCase()));
}

/** "Stützle" -> "STUTZLE". Letters only; anything else is kept so callers can reject it. */
export function plateLetters(word: string): string {
  return word
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();
}

/**
 * The surname that goes on a nameplate, or null when the name does not make a
 * fair one: more than two words (van Riemsdyk, St. Louis), punctuation
 * (O'Reilly, Smith-Schuster), or too short or long for the tiles.
 */
export function plateAnswer(name: string): string | null {
  const words = nameWords(name);
  if (words.length !== 2) return null;
  const letters = plateLetters(words[1] as string);
  if (!/^[A-Z]+$/.test(letters)) return null;
  if (letters.length < NAMEPLATE_MIN || letters.length > NAMEPLATE_MAX) return null;
  return letters;
}

export const GAME_FILES = ['cuts', 'squads', 'rank', 'bust', 'nameplate'] as const;
export type GameFile = (typeof GAME_FILES)[number];
