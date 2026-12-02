import { LEAGUES, MECHANICS, STATS, type League, type Mechanic, type RoundId } from '../../src/shared/catalog';
import { dayNumber } from '../../src/shared/dates';
import { rngFor, shuffled } from '../../src/shared/rng';

/**
 * The plan for a day is a pure function of its calendar date (plus the seed
 * for answer positions). It never depends on where a batch starts or ends, so
 * appending dates later cannot shift what an earlier date was given.
 *
 * A round has five questions. There are three mechanics, three stats per
 * league and three eras, and five does not divide by three, so every round is
 * built the same way from a three-by-three board:
 *
 *   one "single" question, whose mechanic, stat and era appear once, and
 *   a two-by-two grid: the other two mechanics, each with the other two stats.
 *
 * So a round always uses every mechanic and every stat, none more than twice,
 * and never asks the same kind of question about the same stat twice. Which
 * mechanic, stat and era is the single one rotates with the date, at a
 * different phase for each league. The Mixed round is built the same way with
 * leagues in place of stats: one league appears once, the other two twice.
 */

export const ERAS = 3;

export interface Slot {
  round: RoundId;
  /** Position within the round, 0 to 4. */
  index: number;
  league: League;
  mechanic: Mechanic;
  stat: string;
  /** 0 = oldest third of the league's seasons, 2 = newest third. */
  era: number;
  /** Which choice should be the correct one (see evaluate.ts for choice order). */
  target: number;
}

type Shape = Omit<Slot, 'target'>;

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** The slow counters every rotation below is made from. */
function phase(d: number): { r: number; q: number; p: number; k: number } {
  return { r: mod(d, 3), q: mod(Math.floor(d / 3), 3), p: mod(Math.floor(d / 9), 3), k: mod(Math.floor(d / 27), 2) };
}

interface Cell {
  /** Row and column on the three-by-three board. */
  a: number;
  b: number;
  era: number;
  /** Where the cell sits in the two-by-two grid, or null for the single cell. */
  grid: readonly [number, number] | null;
}

/**
 * Five cells of a three-by-three board: the single cell and the two-by-two grid
 * made of the other two rows and the other two columns.
 *
 * Eras: the single cell takes the single era, and the grid is a Latin square of
 * the other two, so a row or a column never gets the same era twice.
 *
 * Order: the two cells on a diagonal of the grid share neither a row nor a
 * column, so the round runs diagonal, single, other diagonal. Neighbours then
 * never share a row or a column, and exactly eight such orders exist.
 */
function five(aSingle: number, bSingle: number, eraSingle: number, flip: number, order: number): Cell[] {
  const rows = [(aSingle + 1) % 3, (aSingle + 2) % 3] as const;
  const columns = [(bSingle + 1) % 3, (bSingle + 2) % 3] as const;
  const eras = [(eraSingle + 1) % 3, (eraSingle + 2) % 3] as const;
  const cell = (i: number, j: number): Cell => ({ a: rows[i] as number, b: columns[j] as number, era: eras[(i + j + flip) % 2] as number, grid: [i, j] });
  const single: Cell = { a: aSingle, b: bSingle, era: eraSingle, grid: null };
  const main = [cell(0, 0), cell(1, 1)];
  const anti = [cell(0, 1), cell(1, 0)];
  const o = mod(order, 8);
  const [first, last] = o < 4 ? [main, anti] : [anti, main];
  const lead = o % 4 < 2 ? first : [...first].reverse();
  const tail = o % 2 === 0 ? last : [...last].reverse();
  return [...lead, single, ...tail];
}

/** Everything about a day's twenty questions except where the correct answers sit. */
function shapeOf(d: number): Shape[] {
  const { r, q, p, k } = phase(d);
  const slots: Shape[] = [];

  LEAGUES.forEach((league, l) => {
    // Each league runs the same rotation at its own phase. Over any nine days a
    // league's single question is every mechanic with every stat exactly once.
    const rl = (r + l) % 3;
    const ql = (q + 2 * l) % 3;
    const cells = five(rl, (2 * rl + ql) % 3, (ql + p) % 3, (k + l) % 2, 5 * d + 3 * l);
    cells.forEach((cell, index) => {
      slots.push({ round: league, index, league, mechanic: MECHANICS[cell.a] as Mechanic, stat: STATS[league][cell.b]!.key, era: cell.era });
    });
  });

  // Mixed: rows are mechanics, columns are leagues. One league appears once and
  // the other two twice, each time with a different mechanic and a different stat.
  const statBase = (q + p) % 3;
  const cells = five((2 * r + q + 1) % 3, r, (r + p + 2) % 3, k, 3 * d + 1);
  cells.forEach((cell, index) => {
    const league = LEAGUES[cell.b] as League;
    const statStep = cell.grid ? 1 + ((cell.grid[0] + cell.grid[1] + k) % 2) : 0;
    slots.push({ round: 'mixed', index, league, mechanic: MECHANICS[cell.a] as Mechanic, stat: STATS[league][(statBase + statStep) % 3]!.key, era: cell.era });
  });

  return slots;
}

/**
 * Answer positions.
 *
 * Each mechanic has one long, endless sequence of answer positions, and its
 * questions take the next ones in order: day after day, round after round. The
 * sequence is made of short blocks, each holding every position equally often
 * in a shuffled order. So over any stretch of days the positions stay close to
 * even wherever a batch happens to start, no day is lopsided, and there is no
 * rhythm to learn.
 *
 *   two choices    blocks of four: each position twice
 *   three choices  blocks of three: each position once
 *
 * To know where a day starts in the sequence without counting from the first
 * day ever, the plan uses its own period: a mechanic is asked exactly 60 times
 * in every nine-day cycle (five times a day in the league rounds, and fifteen
 * times per cycle in the Mixed round).
 */
const BLOCK: Record<Mechanic, readonly number[]> = { more: [0, 0, 1, 1], line: [0, 0, 1, 1], closest: [0, 1, 2] };
export const TARGET_CYCLE_DAYS = 9;
export const TARGETS_PER_CYCLE = 60;

function countOf(shape: readonly Shape[], mechanic: Mechanic): number {
  return shape.filter((slot) => slot.mechanic === mechanic).length;
}

/** How many of this mechanic's questions come before day d. */
function sequenceStart(mechanic: Mechanic, d: number): number {
  const cycle = Math.floor(d / TARGET_CYCLE_DAYS);
  let at = cycle * TARGETS_PER_CYCLE;
  for (let day = cycle * TARGET_CYCLE_DAYS; day < d; day += 1) at += countOf(shapeOf(day), mechanic);
  return at;
}

function sequenceValue(seed: string, mechanic: Mechanic, at: number): number {
  const block = BLOCK[mechanic];
  const number = Math.floor(at / block.length);
  return shuffled(block, rngFor(seed, 'targets', mechanic, number))[at - number * block.length] as number;
}

export function planDay(day: string, seed: string): Slot[] {
  const d = dayNumber(day);
  const shape = shapeOf(d);
  const next = new Map(MECHANICS.map((mechanic) => [mechanic, sequenceStart(mechanic, d)] as const));
  return shape.map((slot) => {
    const at = next.get(slot.mechanic) as number;
    next.set(slot.mechanic, at + 1);
    return { ...slot, target: sequenceValue(seed, slot.mechanic, at) };
  });
}

/** Split a league's seasons (ascending) into three eras of near-equal size. */
export function eraOfSeason(seasons: readonly number[], season: number): number {
  const sorted = [...seasons].sort((x, y) => x - y);
  const at = sorted.indexOf(season);
  if (at === -1) throw new Error(`Season ${season} is not in the pool`);
  return Math.min(ERAS - 1, Math.floor((at * ERAS) / sorted.length));
}
