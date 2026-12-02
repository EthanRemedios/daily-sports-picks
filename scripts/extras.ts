/**
 * npm run content:extras [-- --from 2027-03-01] [--dry-run]
 *
 * Publishes the next version of everything outside the four daily rounds:
 * the question pool for Sudden Death, Blitz and the themed packs, the Mystery
 * Player set, the Imposter word list, and the puzzle lists for the five daily
 * games (Deep Cuts, Squads, Blind Rank, Bust, Nameplate). All of it is built
 * from content/facts.
 *
 * A published version never changes. Run this again after importing a new
 * season; the new version takes over from --from and earlier dates keep the
 * version they had.
 *
 *   --from DAY   first UTC day the new version applies to
 *                (first version: the launch day; later versions: the day after the
 *                last published day, or tomorrow if that is later)
 *   --dry-run    build and check everything, print the report, write nothing
 */
import { addDays, utcDay } from '../src/shared/dates';
import { loadLedger } from './lib/ledger';
import { REPO_ROOT, contentPaths } from './lib/paths';
import { publishExtras } from './lib/publish';

function main(): void {
  const argv = process.argv.slice(2);
  let from: string | undefined;
  let dryRun = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dry-run') dryRun = true;
    else if (argv[i] === '--from') {
      from = argv[i + 1];
      i += 1;
    } else throw new Error(`Unknown option: ${argv[i]}`);
  }
  const paths = contentPaths();
  const hasEarlier = Object.keys(loadLedger(paths).extras ?? {}).length > 0;
  if (!from && hasEarlier) {
    // After the last published day when there is one ahead: those days' rounds were generated
    // around the version they have, and a new version under them could make a game step aside.
    const tomorrow = addDays(utcDay(Date.now()), 1);
    const afterLast = addDays(Object.keys(loadLedger(paths).days).sort().at(-1) ?? tomorrow, 1);
    from = afterLast > tomorrow ? afterLast : tomorrow;
  }

  const result = publishExtras({ paths, from, dryRun });
  console.log(result.report);
  if (dryRun) {
    console.log(`Preview only: arcade and daily-game data ${result.id} would apply from ${result.from}. Nothing was written.`);
  } else {
    console.log(`Published arcade and daily-game data ${result.id}, applying from ${result.from} (UTC).`);
    for (const file of result.written) console.log(`  wrote ${file.replace(`${REPO_ROOT}/`, '')}`);
  }
}

try {
  main();
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
