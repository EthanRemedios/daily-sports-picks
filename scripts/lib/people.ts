import { join } from 'node:path';
import { LEAGUES, type League } from '../../src/shared/catalog';
import type { PeopleFile, Person } from '../../src/shared/people';
import type { FactRecord, FactStore } from './facts';
import { Pool } from './generate';
import { playerRef } from './ledger';
import { type ContentPaths, readJson } from './paths';

export function peopleFile(paths: ContentPaths, league: League): string {
  return join(paths.root, 'content', 'people', `${league}.json`);
}

export interface PeopleStore {
  files: Record<League, PeopleFile>;
  /** league:id -> person */
  byRef: Map<string, Person>;
  /** league:id -> 0..1, how recognizable the name is (from the fact pool). */
  familiarity: Map<string, number>;
  facts: FactStore;
}

export function loadPeople(paths: ContentPaths, facts: FactStore): PeopleStore {
  const files = Object.fromEntries(LEAGUES.map((league) => [league, readJson<PeopleFile>(peopleFile(paths, league))])) as Record<League, PeopleFile>;
  const byRef = new Map<string, Person>();
  for (const league of LEAGUES) for (const person of files[league].people) byRef.set(playerRef(league, person.id), person);
  const pool = new Pool(facts);
  return { files, byRef, familiarity: pool.familiarity, facts };
}

/** Source notes for a published file: every season file and bio file the people came from. */
export function peopleSources(store: PeopleStore, leagues: readonly League[]): Record<string, { name: string; url: string; license: string }> {
  const out: Record<string, { name: string; url: string; license: string }> = {};
  for (const league of leagues) {
    for (const [key, source] of Object.entries(store.files[league].sources)) {
      out[`${league}:${key}`] = { name: source.name, url: source.url.replace(/\/[^/]*$/, ''), license: source.license };
    }
  }
  return out;
}

/** The lowest total kept per league, stat and season: anything above it is certainly in the fact pool. */
export function keptFloor(facts: FactStore): Map<string, number> {
  const floor = new Map<string, number>();
  for (const record of facts.records) {
    const key = `${record.league}|${record.stat}|${record.season}`;
    floor.set(key, Math.min(floor.get(key) ?? Number.POSITIVE_INFINITY, record.value));
  }
  return floor;
}

export function recordsOf(facts: FactStore, league: League, stat: string): FactRecord[] {
  return facts.records.filter((record) => record.league === league && record.stat === stat);
}
