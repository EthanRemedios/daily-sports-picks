import { SCOPE, STATS, type League } from '../../src/shared/catalog';
import { indexFacts, type FactRecord, type FactStore, type SourceInfo } from '../../scripts/lib/facts';

/**
 * Made-up fact stores for generator tests. The values are synthetic on
 * purpose: these tests exercise rules, not real statistics.
 */

export const TEST_SOURCE: SourceInfo = {
  id: 'test-source',
  name: 'Synthetic test data',
  short: 'test',
  publisher: 'tests',
  upstream: 'none',
  license: 'CC0',
  licenseUrl: 'https://example.com/license',
  page: 'https://example.com/data',
  derivation: 'made up',
};

const BASE: Record<string, number> = {
  goals: 40,
  'nhl:assists': 60,
  'nhl:points': 100,
  'nba:points': 2000,
  'nba:assists': 600,
  threes: 250,
  passing_yards: 4500,
  rushing_yards: 1400,
  receiving_tds: 12,
};

function baseValue(league: League, stat: string): number {
  return BASE[`${league}:${stat}`] ?? BASE[stat] ?? 100;
}

export function record(overrides: Partial<FactRecord> & Pick<FactRecord, 'league' | 'stat' | 'season' | 'playerId' | 'value'>): FactRecord {
  const stat = STATS[overrides.league].find((entry) => entry.key === overrides.stat);
  if (!stat) throw new Error(`unknown stat ${overrides.stat}`);
  return {
    seasonLabel: String(overrides.season),
    scope: SCOPE,
    unit: stat.unit,
    player: `Player ${overrides.playerId}`,
    role: 'X',
    rank: 1,
    source: TEST_SOURCE.id,
    sourceUrl: `https://example.com/data/${overrides.league}_${overrides.season}.csv`,
    retrieved: '2026-01-01',
    ...overrides,
  };
}

export function store(records: FactRecord[]): FactStore {
  return { records, byKey: indexFacts(records), sources: { [TEST_SOURCE.id]: TEST_SOURCE } };
}

export interface SyntheticOptions {
  leagues?: readonly League[];
  seasons?: number;
  playersPerSeason?: number;
  firstSeason?: number;
}

/** A regular grid: every league, stat and season has the same number of players with close, distinct totals. */
export function syntheticStore(options: SyntheticOptions = {}): FactStore {
  const leagues = options.leagues ?? (['nhl', 'nba', 'nfl'] as const);
  const seasons = options.seasons ?? 6;
  const players = options.playersPerSeason ?? 12;
  const first = options.firstSeason ?? 2015;
  const records: FactRecord[] = [];
  for (const league of leagues) {
    for (const stat of STATS[league]) {
      const base = baseValue(league, stat.key);
      for (let s = 0; s < seasons; s += 1) {
        for (let p = 0; p < players; p += 1) {
          // Totals step down by about 2% per rank and shift a little by season, so pairs are close and never equal.
          const value = Math.max(1, Math.round(base * (1 - p * 0.02) + s * 3 - p));
          records.push(
            record({
              league,
              stat: stat.key,
              season: first + s,
              playerId: `${league}-${p + 1}`,
              player: `${league.toUpperCase()} Player ${p + 1}`,
              value,
              rank: p + 1,
            }),
          );
        }
      }
    }
  }
  return store(records);
}
