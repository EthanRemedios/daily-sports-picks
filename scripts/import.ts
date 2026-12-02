/**
 * npm run content:import [-- --league nhl,nba,nfl] [--refresh] [--offline]
 *
 * Downloads each league's source files, turns them into normalized fact
 * records and writes content/facts/<league>.json. Those files are committed,
 * so builds, tests, generation and the game itself never need the network.
 *
 *   --league   comma-separated subset to import (default: all three)
 *   --refresh  download again even if a cached copy exists
 *   --offline  use only the cache in .cache/sources; fail if a file is missing
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { LEAGUES, isLeague, type League } from '../src/shared/catalog';
import { SEASONS, SOURCE_FILES, SOURCES, type SeasonSpec } from './import/config';
import { fetchCached, inBatches, readCached, type CachedFile, type DownloadOptions } from './import/download';
import { checkGolden } from './import/golden';
import { normalizeNbaSeason, normalizeNflSeason, normalizeNhlSeason, type SeasonFile } from './import/normalize';
import { factProblems, factsFile, recordKey, type FactRecord, type FactsFile } from './lib/facts';
import { REPO_ROOT, contentPaths, readJson, stableJson, writeText } from './lib/paths';

interface Args {
  leagues: League[];
  refresh: boolean;
  offline: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { leagues: [...LEAGUES], refresh: false, offline: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--refresh') args.refresh = true;
    else if (arg === '--offline') args.offline = true;
    else if (arg === '--league') {
      const list = (argv[i + 1] ?? '').split(',').filter(Boolean);
      i += 1;
      if (list.length === 0 || !list.every(isLeague)) throw new Error(`--league expects any of: ${LEAGUES.join(', ')}`);
      args.leagues = list as League[];
    } else throw new Error(`Unknown option: ${arg}`);
  }
  if (args.refresh && args.offline) throw new Error('--refresh and --offline cannot be combined');
  return args;
}

function asSeasonFile(file: CachedFile): SeasonFile {
  return { url: file.url, retrieved: file.retrieved, text: readCached(file) };
}

async function importSeason(league: League, spec: SeasonSpec, options: DownloadOptions): Promise<FactRecord[]> {
  if (league === 'nhl') {
    const [box, rosters] = await Promise.all([
      fetchCached(SOURCE_FILES.nhlPlayerBox(spec.id), options),
      fetchCached(SOURCE_FILES.nhlRosters(spec.id), options),
    ]);
    return normalizeNhlSeason(spec, asSeasonFile(box), asSeasonFile(rosters));
  }
  if (league === 'nba') {
    return normalizeNbaSeason(spec, asSeasonFile(await fetchCached(SOURCE_FILES.nbaSeasonStats(spec.id), options)));
  }
  return normalizeNflSeason(spec, asSeasonFile(await fetchCached(SOURCE_FILES.nflSeasonStats(spec.id), options)));
}

function describeChanges(previous: FactsFile | null, next: FactRecord[]): string[] {
  if (!previous) return ['  new file'];
  const before = new Map(previous.records.map((record) => [recordKey(record), record]));
  const after = new Map(next.map((record) => [recordKey(record), record]));
  const lines: string[] = [];
  let added = 0;
  let removed = 0;
  const changed: string[] = [];
  for (const [key, record] of after) {
    const old = before.get(key);
    if (!old) added += 1;
    else if (old.value !== record.value) changed.push(`    ${key}: ${old.value} -> ${record.value}`);
  }
  for (const key of before.keys()) if (!after.has(key)) removed += 1;
  lines.push(`  ${added} added, ${removed} removed, ${changed.length} changed value`);
  if (changed.length > 0) {
    lines.push('  Values that changed at the source (published questions are never rewritten; review them):');
    lines.push(...changed.slice(0, 40));
    if (changed.length > 40) lines.push(`    … and ${changed.length - 40} more`);
  }
  return lines;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const paths = contentPaths();
  const options: DownloadOptions = {
    cacheDir: join(REPO_ROOT, '.cache', 'sources'),
    refresh: args.refresh,
    offline: args.offline,
    log: (line) => console.log(line),
  };

  for (const league of args.leagues) {
    const seasons = SEASONS[league];
    console.log(`\n${league.toUpperCase()}: ${seasons.length} seasons (${seasons[0]?.label} to ${seasons.at(-1)?.label})`);
    const perSeason = await inBatches(seasons, 3, (spec) => importSeason(league, spec, options));
    const records = unifyNames(perSeason.flat());

    const problems = records.flatMap((record) =>
      factProblems(record, { [SOURCES[league].id]: SOURCES[league] }).map((problem) => `${recordKey(record)}: ${problem}`),
    );
    if (problems.length > 0) {
      throw new Error(`${league}: ${problems.length} incomplete records, e.g.\n  ${problems.slice(0, 5).join('\n  ')}`);
    }

    const golden = checkGolden(records);
    if (golden.failures.length > 0) {
      throw new Error(`${league}: source disagrees with known official totals:\n  ${golden.failures.join('\n  ')}`);
    }

    const file = factsFile(paths, league);
    const previous = existsSync(file) ? readJson<FactsFile>(file) : null;
    const next: FactsFile = { v: 1, league, sources: { [SOURCES[league].id]: SOURCES[league] }, records };
    writeText(file, compactFacts(next));

    const retrieved = [...new Set(records.map((record) => record.retrieved))].sort();
    console.log(`  ${records.length} records, ${golden.checked} spot checks passed, retrieved ${retrieved.join(', ')}`);
    for (const line of describeChanges(previous, records)) console.log(line);
    console.log(`  wrote ${file.replace(`${REPO_ROOT}/`, '')}`);
  }
}

/**
 * A source sometimes renames a player between seasons ("Jimmy Butler" became
 * "Jimmy Butler III"). The stable id is what identifies a player, so every
 * record of that id shows the name from the player's most recent season.
 */
function unifyNames(records: FactRecord[]): FactRecord[] {
  const latest = new Map<string, { season: number; name: string }>();
  for (const record of records) {
    const seen = latest.get(record.playerId);
    if (!seen || record.season > seen.season) latest.set(record.playerId, { season: record.season, name: record.player });
  }
  return records.map((record) => ({ ...record, player: (latest.get(record.playerId) as { name: string }).name }));
}

/** One record per line keeps the file readable and the diffs small. */
function compactFacts(file: FactsFile): string {
  const head = stableJson({ v: file.v, league: file.league, sources: file.sources }).trimEnd().slice(0, -1).trimEnd();
  const lines = file.records.map((record) => `    ${JSON.stringify(record)}`);
  return `${head},\n  "records": [\n${lines.join(',\n')}\n  ]\n}\n`;
}

main().catch((error: unknown) => {
  console.error(`\nImport failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
