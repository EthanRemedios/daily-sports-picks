import { LEAGUES, MECHANICS, ROUNDS, STATS, type League, type Mechanic, type RoundId } from '../../src/shared/catalog';
import { dayNumber } from '../../src/shared/dates';
import { rngFor, shuffled } from '../../src/shared/rng';

/**
 * The plan for a day is a pure function of its calendar date (plus the seed
 * for answer positions). It never depends on where a batch starts or ends, so
 * appending dates later cannot shift what an earlier date was given.
 *
 * Every round uses all three mechanics. Their order, the stat each one gets,
 * the era the season is drawn from and, in the Mixed round, which league gets
 * which mechanic all rotate with the date.
 */

export const ERAS = 3;

export interface Slot {
  round: RoundId;
  /** Position within the round, 0 to 2. */
  index: number;
  league: League;
  mechanic: Mechanic;
  stat: string;
  /** 0 = oldest third of the league's seasons, 2 = newest third. */
  era: number;
  /** Which choice should be the correct one (see evaluate.ts for choice order). */
  target: number;
}

/** The six orders of three things. 0–2 are rotations, 3–5 are reflections. */
const ORDERS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 1, 2],
  [1, 2, 0],
  [2, 0, 1],
  [0, 2, 1],
  [2, 1, 0],
  [1, 0, 2],
];

function order(n: number): readonly [number, number, number] {
  return ORDERS[((n % 6) + 6) % 6] as readonly [number, number, number];
}

function leagueMechanics(d: number, l: number): readonly [number, number, number] {
  return order(d + 2 * l);
}

function leagueStat(d: number, l: number, i: number): number {
  return (i + 2 * d + l) % 3;
}

function leagueEra(d: number, l: number, i: number): number {
  return (2 * i + Math.floor(d / 6) + 2 * l) % 3;
}

/**
 * Answer positions for a mechanic's four questions of the day (one per round).
 *
 * They are balanced in small blocks of days: over a block every choice is
 * correct equally often, and inside a block the split is shuffled so there is
 * no rhythm to learn. No single day is ever lopsided, which keeps any stretch
 * of days close to even wherever a batch happens to start.
 *
 *   two choices    2-day blocks: one day splits 1-3, 2-2 or 3-1, the other day mirrors it
 *   three choices  3-day blocks: every day has each position once plus one extra,
 *                  and the extra is a different position on each of the three days
 */
function targetsFor(seed: string, mechanic: Mechanic, d: number): number[] {
  const choices = mechanic === 'closest' ? 3 : 2;
  const block = Math.floor(d / choices);
  const dayInBlock = ((d % choices) + choices) % choices;
  const blockRng = rngFor(seed, 'targets', mechanic, block);
  let counts: number[];
  if (choices === 2) {
    const first = [1, 2, 2, 3][Math.floor(blockRng() * 4)] as number;
    const zeros = dayInBlock === 0 ? first : ROUNDS.length - first;
    counts = [zeros, ROUNDS.length - zeros];
  } else {
    const extra = shuffled([0, 1, 2], blockRng)[dayInBlock] as number;
    counts = [0, 1, 2].map((position) => (position === extra ? 2 : 1));
  }
  const pool = counts.flatMap((count, choice) => Array<number>(count).fill(choice));
  return shuffled(pool, rngFor(seed, 'targets', mechanic, block, 'day', dayInBlock));
}

export function planDay(day: string, seed: string): Slot[] {
  const d = dayNumber(day);
  const targets = new Map(MECHANICS.map((mechanic) => [mechanic, targetsFor(seed, mechanic, d)] as const));
  const slots: Slot[] = [];
  const target = (mechanic: Mechanic, roundIndex: number): number =>
    (targets.get(mechanic) as number[])[roundIndex] as number;

  LEAGUES.forEach((league, l) => {
    const mechanics = leagueMechanics(d, l);
    for (let i = 0; i < 3; i += 1) {
      const mechanic = MECHANICS[mechanics[i] as number] as Mechanic;
      slots.push({
        round: league,
        index: i,
        league,
        mechanic,
        stat: STATS[league][leagueStat(d, l, i)]!.key,
        era: leagueEra(d, l, i),
        target: target(mechanic, l),
      });
    }
  });

  // Mixed: one question per league. League order and the mechanic each league
  // gets both rotate daily. Stat and era also step every day, with a slower
  // shift every six days so that, over time, every league meets every
  // mechanic, stat and era here equally often.
  const leagueOrder = order(5 * d + 1);
  const mechanicOrder = order(d + 1);
  const slow = Math.floor(d / 6);
  for (let j = 0; j < 3; j += 1) {
    const l = leagueOrder[j] as number;
    const league = LEAGUES[l] as League;
    const mechanic = MECHANICS[mechanicOrder[j] as number] as Mechanic;
    slots.push({
      round: 'mixed',
      index: j,
      league,
      mechanic,
      stat: STATS[league][(d + slow) % 3]!.key,
      era: (d + l + 2 * slow) % 3,
      target: target(mechanic, ROUNDS.indexOf('mixed')),
    });
  }
  return slots;
}

/** Split a league's seasons (ascending) into three eras of near-equal size. */
export function eraOfSeason(seasons: readonly number[], season: number): number {
  const sorted = [...seasons].sort((x, y) => x - y);
  const at = sorted.indexOf(season);
  if (at === -1) throw new Error(`Season ${season} is not in the pool`);
  return Math.min(ERAS - 1, Math.floor((at * ERAS) / sorted.length));
}
