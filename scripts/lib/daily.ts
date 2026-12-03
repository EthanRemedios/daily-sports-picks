import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { League } from '../../src/shared/catalog';
import { extrasFor, type MysterySet } from '../../src/shared/extras';
import { GAME_FILES, type GameFile } from '../../src/shared/games';
import { ALL_PICKS, pickKey, pickLeagues, spanStart, type DailyIndex, type DailyRef, type Pick } from '../../src/shared/picks';
import { indexFacts, type FactStore } from './facts';
import { buildGames, serializeGames, type GamesBundle } from './games';
import { type ContentPaths, extrasFile, readJson, readJsonIfExists, sha256, writeText } from './paths';
import { loadConfig } from './publish';

/**
 * The daily games (Deep Cuts, Squads, Blind Rank, Bust, Nameplate) are played
 * with a pick: a league, or all three, and every season on file or only the
 * last ten or five. Each pick has its own list of puzzles per game, built here
 * from only the facts that pick covers:
 *
 *   public/data/daily/<version>/<game>/<league>-<span>.json
 *   public/data/daily/index.json   the versions and the day each applies from
 *
 * A list holds up to GAME_CYCLE days and never repeats inside itself. A narrow
 * pick (one league, last five seasons) can have fewer puzzles; its list simply
 * comes round sooner.
 */

/** A list is allowed to end short once it has this many days. Fewer means the pick is too thin to offer. */
export const SHORTEST_LIST = 7;

export function dailyDir(paths: ContentPaths): string {
  return join(paths.root, 'public', 'data', 'daily');
}

export function dailyIndexFile(paths: ContentPaths): string {
  return join(dailyDir(paths), 'index.json');
}

export function dailyFile(paths: ContentPaths, id: string, game: GameFile, pick: Pick): string {
  return join(dailyDir(paths), id, game, `${pickKey(pick)}.json`);
}

export function latestSeasons(facts: FactStore): Record<League, number> {
  const out = { nhl: 0, nba: 0, nfl: 0 } as Record<League, number>;
  for (const record of facts.records) out[record.league] = Math.max(out[record.league], record.season);
  return out;
}

/** Only the facts a pick covers: its leagues, and within each the seasons of its span. */
export function factsForPick(facts: FactStore, pick: Pick, through: Record<League, number>): FactStore {
  const leagues = new Set<League>(pickLeagues(pick));
  const records = facts.records.filter(
    (record) => leagues.has(record.league) && record.season <= through[record.league] && record.season >= spanStart(pick.span, through[record.league]),
  );
  return { records, byKey: indexFacts(records), sources: facts.sources };
}

export interface DailyBuild {
  id: string;
  through: Record<League, number>;
  lists: Map<string, GamesBundle>;
}

export function buildDaily(facts: FactStore, id: string, seed: string, mystery: MysterySet, picks: readonly Pick[] = ALL_PICKS): DailyBuild {
  const through = latestSeasons(facts);
  const lists = new Map<string, GamesBundle>();
  for (const pick of picks) {
    const own = factsForPick(facts, pick, through);
    // Every pick gets its own seed, so the same player is not dealt on the same day across picks.
    lists.set(pickKey(pick), buildGames(own, id, `${seed}|${pickKey(pick)}`, mystery, { leagues: pickLeagues(pick), shortAfter: SHORTEST_LIST, clues: facts }));
  }
  return { id, through, lists };
}

/** Every file of a version, by path. */
export function serializeDaily(paths: ContentPaths, build: DailyBuild): Map<string, string> {
  const files = new Map<string, string>();
  for (const pick of ALL_PICKS) {
    const bundle = build.lists.get(pickKey(pick));
    if (!bundle) continue;
    const texts = serializeGames(bundle);
    for (const game of GAME_FILES) files.set(dailyFile(paths, build.id, game, pick), texts[game]);
  }
  return files;
}

/** How many days each pick's list of each game holds. */
export function listLengths(build: DailyBuild): Array<{ pick: string; lengths: Record<GameFile, number> }> {
  return [...build.lists.entries()].map(([pick, bundle]) => ({
    pick,
    lengths: {
      cuts: Math.min(...Object.values(bundle.cuts.order).map((list) => new Set(list).size)),
      squads: bundle.squads.puzzles.length,
      rank: bundle.rank.puzzles.length,
      bust: bundle.bust.puzzles.length,
      nameplate: bundle.nameplate.entries.length,
    },
  }));
}

export function readDailyIndex(paths: ContentPaths): DailyIndex {
  return readJsonIfExists<DailyIndex>(dailyIndexFile(paths)) ?? { v: 1, versions: [] };
}

/** The Mystery Player set in force on a day: the Nameplate lists keep clear of its players. */
export function mysteryOn(paths: ContentPaths, day: string): MysterySet {
  const index = readJson<{ extras?: Array<{ id: string; from: string }> }>(paths.index);
  const ref = extrasFor(index.extras, day);
  if (!ref) throw new Error(`No arcade data is published for ${day}; publish it first (npm run content:extras).`);
  return readJson<MysterySet>(extrasFile(paths, ref.id, 'mystery'));
}

export function nextDailyId(paths: ContentPaths): string {
  const taken = existsSync(dailyDir(paths)) ? readdirSync(dailyDir(paths)).filter((name) => /^d\d+$/.test(name)) : [];
  return `d${taken.length + 1}`;
}

export interface PublishDailyResult {
  id: string;
  from: string;
  written: string[];
  build: DailyBuild;
}

/**
 * Build a version and write it. A version already on disk is never changed:
 * rebuilding one that exists must produce the very same files, or this fails.
 */
export function publishDaily(paths: ContentPaths, options: { from: string; facts: FactStore; id?: string; dryRun?: boolean }): PublishDailyResult {
  const config = loadConfig(paths);
  const index = readDailyIndex(paths);
  const existing = options.id ? index.versions.find((ref) => ref.id === options.id) : undefined;
  const id = options.id ?? nextDailyId(paths);
  const from = existing?.from ?? options.from;
  const build = buildDaily(options.facts, id, config.seed, mysteryOn(paths, from));
  const files = serializeDaily(paths, build);
  const written: string[] = [];
  for (const [file, text] of files) {
    const before = existsSync(file) ? sha256(readFileSync(file, 'utf8')) : null;
    if (before !== null) {
      if (before !== sha256(text)) throw new Error(`${file} is already published with different content. A published version never changes; publish a new one.`);
      continue;
    }
    if (!options.dryRun) writeText(file, text);
    written.push(file);
  }
  if (!existing && !options.dryRun) {
    const ref: DailyRef = { id, from, through: build.through };
    const versions = [...index.versions, ref].sort((x, y) => x.from.localeCompare(y.from));
    writeText(dailyIndexFile(paths), `${JSON.stringify({ v: 1, versions }, null, 2)}\n`);
    written.push(dailyIndexFile(paths));
  }
  return { id, from, written, build };
}
