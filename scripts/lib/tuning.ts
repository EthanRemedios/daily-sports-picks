import type { League } from '../../src/shared/catalog';

/**
 * Numbers that shape how questions feel. Changing them affects only dates
 * generated afterwards; published days are never regenerated.
 */

export interface StatTuning {
  /** Higher or Lower: benchmarks are whole multiples of this. */
  lineStep: number;
  /** Higher or Lower: the benchmark is at least this far from the real total. */
  lineMinGap: number;
  /** Closest Guess: options are whole multiples of this. */
  optionStep: number;
  /** Closest Guess: gaps between options to choose from, as fractions of the real total. */
  spacings: readonly number[];
  /** Closest Guess: smallest allowed gap between options. */
  minSpacing: number;
}

export const STAT_TUNING: Record<League, Record<string, StatTuning>> = {
  nhl: {
    goals: { lineStep: 5, lineMinGap: 2, optionStep: 1, spacings: [0.16, 0.2, 0.25], minSpacing: 5 },
    assists: { lineStep: 5, lineMinGap: 2, optionStep: 1, spacings: [0.14, 0.18, 0.22], minSpacing: 6 },
    points: { lineStep: 5, lineMinGap: 3, optionStep: 1, spacings: [0.12, 0.15, 0.19], minSpacing: 8 },
  },
  nba: {
    points: { lineStep: 50, lineMinGap: 40, optionStep: 25, spacings: [0.08, 0.11, 0.14], minSpacing: 125 },
    assists: { lineStep: 25, lineMinGap: 12, optionStep: 10, spacings: [0.11, 0.15, 0.19], minSpacing: 40 },
    threes: { lineStep: 10, lineMinGap: 5, optionStep: 5, spacings: [0.13, 0.17, 0.22], minSpacing: 20 },
  },
  nfl: {
    passing_yards: { lineStep: 100, lineMinGap: 60, optionStep: 50, spacings: [0.07, 0.09, 0.12], minSpacing: 250 },
    rushing_yards: { lineStep: 50, lineMinGap: 30, optionStep: 25, spacings: [0.1, 0.13, 0.17], minSpacing: 100 },
    receiving_tds: { lineStep: 1, lineMinGap: 1, optionStep: 1, spacings: [0.3, 0.4], minSpacing: 3 },
  },
};

export function tuningFor(league: League, stat: string): StatTuning {
  const tuning = STAT_TUNING[league][stat];
  if (!tuning) throw new Error(`No tuning for ${league} ${stat}`);
  return tuning;
}

export const TUNING = {
  /** Who Had More: the two totals differ by at most this share of the larger one. */
  moreMaxGap: 0.18,
  /** Who Had More: closeness tiers (upper bound of relative gap) and how often each is aimed for. */
  moreTiers: [
    { upTo: 0.04, share: 0.35 },
    { upTo: 0.1, share: 0.45 },
    { upTo: 0.18, share: 0.2 },
  ],
  /** Higher or Lower: benchmark distance as a share of the real total. */
  lineMinShare: 0.03,
  lineMaxShare: 0.13,
  /** Closest Guess: the nearest option sits within this share of the option gap from the real total. */
  closestMaxOffset: 0.3,
  /** Closest Guess: the nearest option beats the runner-up by at least this share of the option gap. */
  closestMinMargin: 0.25,
  /** Benchmarks and options stay inside the range real totals occupy, with a little slack. */
  plausibleLow: 0.75,
  plausibleHigh: 1.1,

  /** A matchup cannot return for this many days after it is used. */
  matchupCooldownDays: 7,

  /** Soft preferences that keep players rotating. Weights multiply. */
  recentPlayerDays: 3,
  recentPlayerWeight: 0.05,
  weekPlayerDays: 7,
  weekPlayerWeight: 0.3,
  busyPlayerWindowDays: 28,
  busyPlayerUses: 3,
  busyPlayerWeight: 0.2,
  reusedFactWeight: 0.1,
  /** Candidates outside the closeness tier aimed for are still possible, just unlikely. */
  offTierWeight: 0.05,
  /**
   * Recognizability. A player counts as fully familiar when he has as many
   * records in the pool as the league's 90th-percentile player, or when he
   * once finished near the top of a stat (see peakFamiliarity).
   */
  familiarQuantile: 0.9,
  familiarityFloor: 0.08,
  familiarityPower: 1.5,
} as const;

/** Rank 1 weighs 1, rank 7 half, rank 40 about an eighth. */
export function rankWeight(rank: number): number {
  return 1 / (1 + (rank - 1) / 6);
}

/** A top finish makes a name familiar even with few seasons in the pool. */
export function peakFamiliarity(bestRank: number): number {
  if (bestRank <= 3) return 1;
  if (bestRank <= 5) return 0.8;
  if (bestRank <= 10) return 0.6;
  return 0;
}

/**
 * 0..1: how likely a casual fan is to know the name. Players who appear across
 * many seasons and stats, or who once led the league, score high.
 */
export function familiarity(recordsForPlayer: number, familiarRecords: number, bestRank: number): number {
  const byCount = Math.min(1, recordsForPlayer / Math.max(1, familiarRecords));
  return Math.max(TUNING.familiarityFloor, byCount, peakFamiliarity(bestRank));
}
