import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { LEAGUES, SCOPE, type League, type Scope } from '../../src/shared/catalog';
import { factKey } from '../../src/shared/keys';
import { readJson, type ContentPaths } from './paths';

/** Where a number came from, and under which terms it may be reused. */
export interface SourceInfo {
  id: string;
  /** Full dataset name. */
  name: string;
  /** Short label shown to players next to a revealed answer. */
  short: string;
  publisher: string;
  /** Where the publisher collects the numbers from. */
  upstream: string;
  license: string;
  licenseUrl: string;
  /** Human-readable landing page for the dataset. */
  page: string;
  /** What the importer does to the published numbers, if anything. */
  derivation: string;
}

/**
 * One normalized fact: one player's regular-season total for one stat.
 * Every question is built from these records and from nothing else.
 */
export interface FactRecord {
  league: League;
  /** Season id as the source writes it: ending year for NHL and NBA, season year for NFL. */
  season: number;
  seasonLabel: string;
  /** Present when the season was not a full-length schedule. */
  seasonNote?: string;
  scope: Scope;
  /** Stat key from src/shared/catalog.ts. */
  stat: string;
  unit: string;
  /** Stable player id from the source dataset. */
  playerId: string;
  player: string;
  /** Position group used to keep comparisons between like roles. */
  role: string;
  /** Exact value from the source. */
  value: number;
  /** Rank within this league, season and stat among the records kept (1 = highest). */
  rank: number;
  /**
   * Teams the total was earned with, when the source says. NHL: team codes in
   * order of appearance. NBA: the one team's name (absent for a split season).
   */
  teams?: string[];
  /** True when the total spans two or more teams. */
  combined?: true;
  /** NFL only: the franchise code the source lists for the player's most recent game that season. */
  endTeam?: string;
  /** Key into FactsFile.sources. */
  source: string;
  /** The exact file the value was read from. */
  sourceUrl: string;
  /** UTC date that file was downloaded. */
  retrieved: string;
}

export interface FactsFile {
  v: 1;
  league: League;
  sources: Record<string, SourceInfo>;
  records: FactRecord[];
}

export function recordKey(record: FactRecord): string {
  return factKey(record.league, record.stat, record.scope, record.season, record.playerId);
}

export function factsFile(paths: ContentPaths, league: League): string {
  return join(paths.factsDir, `${league}.json`);
}

export interface FactStore {
  records: FactRecord[];
  byKey: Map<string, FactRecord>;
  sources: Record<string, SourceInfo>;
}

export function loadFacts(paths: ContentPaths): FactStore {
  const records: FactRecord[] = [];
  const sources: Record<string, SourceInfo> = {};
  for (const league of LEAGUES) {
    const file = factsFile(paths, league);
    if (!existsSync(file)) {
      throw new Error(`Missing ${file}. Run "npm run content:import" to build it from the source datasets.`);
    }
    const parsed = readJson<FactsFile>(file);
    Object.assign(sources, parsed.sources);
    records.push(...parsed.records);
  }
  return { records, byKey: indexFacts(records), sources };
}

export function indexFacts(records: readonly FactRecord[]): Map<string, FactRecord> {
  const byKey = new Map<string, FactRecord>();
  for (const record of records) {
    const key = recordKey(record);
    if (byKey.has(key)) throw new Error(`Duplicate fact record: ${key}`);
    byKey.set(key, record);
  }
  return byKey;
}

export interface Standing {
  /** 1 for the leader. Players level on a total share a place. */
  place: number;
  /** True when another leader counted for that season has the same total. */
  tied: boolean;
}

/**
 * Where every record finished among the leaders kept for its league, season
 * and stat, keyed by recordKey(). `rank` on a record is its position in the
 * file, which splits ties arbitrarily; this is the place a person would say.
 */
export function standings(records: readonly FactRecord[]): Map<string, Standing> {
  const groups = new Map<string, FactRecord[]>();
  for (const record of records) {
    const key = `${record.league}|${record.stat}|${record.season}`;
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }
  const out = new Map<string, Standing>();
  for (const group of groups.values()) {
    for (const record of group) {
      out.set(recordKey(record), {
        place: 1 + group.filter((other) => other.value > record.value).length,
        tied: group.some((other) => other !== record && other.value === record.value),
      });
    }
  }
  return out;
}

const STANDINGS = new WeakMap<FactStore, Map<string, Standing>>();

/** A subject's place that season, when it carries one, must be what the fact records say. */
export function placeProblems(subject: { place?: number; tied?: true }, record: FactRecord, facts: FactStore): string[] {
  if (subject.place === undefined && subject.tied === undefined) return [];
  let places = STANDINGS.get(facts);
  if (!places) {
    places = standings(facts.records);
    STANDINGS.set(facts, places);
  }
  const standing = places.get(recordKey(record));
  if (!standing) return ['no standing can be worked out for this total'];
  const problems: string[] = [];
  if (subject.place !== standing.place) problems.push(`place ${String(subject.place)} should be ${standing.place}`);
  if (Boolean(subject.tied) !== standing.tied) problems.push(`tied flag should be ${String(standing.tied)}`);
  return problems;
}

/** Fields that must be present and non-empty on every record. */
export const REQUIRED_FACT_FIELDS = [
  'league',
  'season',
  'seasonLabel',
  'scope',
  'stat',
  'unit',
  'playerId',
  'player',
  'role',
  'value',
  'rank',
  'source',
  'sourceUrl',
  'retrieved',
] as const satisfies ReadonlyArray<keyof FactRecord>;

/** Provenance problems with a record. Empty means complete. */
export function factProblems(record: FactRecord, sources: Record<string, SourceInfo>): string[] {
  const problems: string[] = [];
  for (const field of REQUIRED_FACT_FIELDS) {
    const value = record[field];
    if (value === undefined || value === null || value === '') problems.push(`missing ${field}`);
  }
  if (record.scope !== SCOPE) problems.push(`scope is "${record.scope}", expected "${SCOPE}"`);
  if (!Number.isInteger(record.value) || record.value < 0) problems.push(`value is not a whole number (${record.value})`);
  if (!/^https:\/\//.test(record.sourceUrl ?? '')) problems.push('sourceUrl is not an https URL');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(record.retrieved ?? '')) problems.push('retrieved is not a date');
  const source = sources[record.source];
  if (!source) problems.push(`unknown source "${record.source}"`);
  else if (!source.license || !source.page) problems.push(`source "${record.source}" has no license or page`);
  return problems;
}
