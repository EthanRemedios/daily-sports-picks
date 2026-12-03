/**
 * npm run content:daily [-- --from 2027-03-01] [--id d1] [--dry-run]
 *
 * Builds the puzzle lists for the five daily games, one list per game per
 * pick (league and span of seasons), and publishes them as a new version.
 * Run it after importing a new season. With --id, rebuilds a version that is
 * already published and checks it comes out byte for byte the same.
 *
 *   --from DAY   first UTC day the new version applies to (default: tomorrow;
 *                the first version applies from the launch day)
 */
import { GAME_FILES } from '../src/shared/games';
import { PEOPLE_GAMES } from './lib/daily';
import { addDays, utcDay } from '../src/shared/dates';
import { listLengths, publishDaily, readDailyIndex } from './lib/daily';
import { loadFacts } from './lib/facts';
import { REPO_ROOT, contentPaths } from './lib/paths';
import { loadConfig } from './lib/publish';

function main(): void {
  const argv = process.argv.slice(2);
  let from: string | undefined;
  let id: string | undefined;
  let dryRun = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dry-run') dryRun = true;
    else if (argv[i] === '--from') from = argv[(i += 1)];
    else if (argv[i] === '--id') id = argv[(i += 1)];
    else throw new Error(`Unknown option: ${argv[i]}`);
  }
  const paths = contentPaths();
  const first = readDailyIndex(paths).versions.length === 0;
  from ??= first ? loadConfig(paths).launchDay : addDays(utcDay(Date.now()), 1);
  const started = Date.now();
  const result = publishDaily(paths, { from, id, dryRun, facts: loadFacts(paths) });
  console.log(`Daily games ${result.id}, from ${result.from}, built in ${Math.round((Date.now() - started) / 1000)}s. Days per list (Deep Cuts: the shortest of its three):`);
  console.log(`  ${'pick'.padEnd(8)} ${[...GAME_FILES, ...PEOPLE_GAMES].map((game) => game.padStart(9)).join(' ')}`);
  for (const row of listLengths(result.build)) console.log(`  ${row.pick.padEnd(8)} ${[...GAME_FILES, ...PEOPLE_GAMES].map((game) => String(row.lengths[game]).padStart(9)).join(' ')}`);
  if (dryRun) console.log('Preview only. Nothing was written.');
  else for (const file of result.written) console.log(`  wrote ${file.replace(`${REPO_ROOT}/`, '')}`);
}

try {
  main();
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
