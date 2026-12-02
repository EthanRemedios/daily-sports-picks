/**
 * npm run content:verify-sources [-- --refresh] [--offline] [--league nhl,nba,nfl]
 *
 * Checks published answers against the files they cite. For every number shown
 * in a published question this opens the exact source file named in the fact
 * record and looks the value up again with separate, deliberately simple code
 * (it does not reuse the importer). Any difference is reported and the command
 * exits with code 1.
 *
 *   --refresh  download the source files again instead of using the cache
 *   --offline  use only the cache in .cache/sources
 *   --league   limit the check to some leagues
 */
import { join } from 'node:path';
import { LEAGUES, isLeague, type League } from '../src/shared/catalog';
import { factKeysOf, subjectsOf } from '../src/shared/keys';
import { fetchCached, readCached, type DownloadOptions } from './import/download';
import { readCsv } from './lib/csv';
import { loadFacts, type FactRecord } from './lib/facts';
import { allQuestions } from './lib/ledger';
import { REPO_ROOT, contentPaths } from './lib/paths';
import { readPublished } from './lib/validate';

interface Lookup {
  record: FactRecord;
  shown: number;
  question: string;
}

/** NHL: add up the skater's regular-season game rows. */
function nhlTotals(text: string): Map<string, Record<string, number>> {
  const totals = new Map<string, Record<string, number>>();
  for (const row of readCsv(text)) {
    if ((row.game_id ?? '').slice(4, 6) !== '02' || row.goals === '') continue;
    const id = row.player_id ?? '';
    const sum = totals.get(id) ?? { goals: 0, assists: 0, points: 0 };
    sum.goals = (sum.goals ?? 0) + Number(row.goals);
    sum.assists = (sum.assists ?? 0) + Number(row.assists);
    sum.points = (sum.points ?? 0) + Number(row.points);
    totals.set(id, sum);
  }
  return totals;
}

/** NBA: read the season-total rows as published. */
function nbaTotals(text: string): Map<string, Record<string, number>> {
  const totals = new Map<string, Record<string, number>>();
  for (const row of readCsv(text)) {
    if (row.category !== 'totals') continue;
    const id = row.athlete_id ?? '';
    const entry = totals.get(id) ?? {};
    if (row.stat_name === 'points') entry.points = Number(row.display_value);
    else if (row.stat_name === 'assists') entry.assists = Number(row.display_value);
    else if ((row.stat_name ?? '').startsWith('threePointFieldGoalsMade-')) entry.threes = Number((row.display_value ?? '').split('-')[0]);
    totals.set(id, entry);
  }
  return totals;
}

/** NFL: read the player's regular-season row as published. */
function nflTotals(text: string): Map<string, Record<string, number>> {
  const totals = new Map<string, Record<string, number>>();
  for (const row of readCsv(text)) {
    if (!row.player_id || row.season_type !== 'REG') continue;
    totals.set(row.player_id, {
      passing_yards: Number(row.passing_yards),
      rushing_yards: Number(row.rushing_yards),
      receiving_tds: Number(row.receiving_tds),
    });
  }
  return totals;
}

const READERS: Record<League, (text: string) => Map<string, Record<string, number>>> = {
  nhl: nhlTotals,
  nba: nbaTotals,
  nfl: nflTotals,
};

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const leagueArg = argv.includes('--league') ? (argv[argv.indexOf('--league') + 1] ?? '').split(',') : [...LEAGUES];
  if (!leagueArg.every(isLeague)) throw new Error(`--league expects any of: ${LEAGUES.join(', ')}`);
  const leagues = leagueArg as League[];
  const options: DownloadOptions = {
    cacheDir: join(REPO_ROOT, '.cache', 'sources'),
    refresh: argv.includes('--refresh'),
    offline: argv.includes('--offline'),
    log: (line) => console.log(line),
  };

  const paths = contentPaths();
  const facts = loadFacts(paths);
  const byFile = new Map<string, Lookup[]>();
  for (const day of readPublished(paths)) {
    for (const question of allQuestions(day.manifest)) {
      if (!leagues.includes(question.league)) continue;
      const keys = factKeysOf(question);
      subjectsOf(question).forEach((subject, i) => {
        const record = facts.byKey.get(keys[i] as string);
        if (!record) throw new Error(`${question.id}: no fact record for ${subject.name}. Run "npm run content:validate".`);
        const list = byFile.get(record.sourceUrl) ?? [];
        list.push({ record, shown: subject.value, question: question.id });
        byFile.set(record.sourceUrl, list);
      });
    }
  }

  const mismatches: string[] = [];
  const checked: Record<League, number> = { nhl: 0, nba: 0, nfl: 0 };
  const examples: Record<League, string> = { nhl: '', nba: '', nfl: '' };
  const retrieved = new Set<string>();

  for (const url of [...byFile.keys()].sort()) {
    const lookups = byFile.get(url) as Lookup[];
    const league = (lookups[0] as Lookup).record.league;
    const file = await fetchCached(url, options);
    retrieved.add(file.retrieved);
    const totals = READERS[league](readCached(file));
    for (const lookup of lookups) {
      const { record } = lookup;
      const inSource = totals.get(record.playerId)?.[record.stat];
      checked[league] += 1;
      if (inSource !== lookup.shown) {
        mismatches.push(
          `${lookup.question}: ${record.player} ${record.seasonLabel} ${record.stat} shows ${lookup.shown}, source file has ${String(inSource)} (${url})`,
        );
      } else if (!examples[league]) {
        examples[league] = `${record.player}, ${record.seasonLabel} ${record.stat}: ${lookup.shown} (${url.split('/').pop()})`;
      }
    }
  }

  console.log(`\nSource files read: ${byFile.size} (downloaded ${[...retrieved].sort().join(', ')}).`);
  for (const league of leagues) {
    console.log(`${league.toUpperCase()}: ${checked[league]} published numbers match their source file. Example: ${examples[league] || 'none'}`);
  }
  if (mismatches.length > 0) {
    console.error(`\n${mismatches.length} numbers differ from their source:\n  ${mismatches.join('\n  ')}`);
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
