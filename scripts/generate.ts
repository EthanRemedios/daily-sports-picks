/**
 * npm run content:preview [-- --days 14] [--start 2026-12-15]
 * npm run content:append  [-- --days 14] [--start 2026-12-15]
 *
 * Builds the next dates of questions from content/facts. Preview prints the
 * review report and writes nothing. Append prints the same report, then writes
 * the new day files, the index, the ledger and a copy of the report.
 *
 * The result depends only on the facts, the ledger, the blocklist, the seed
 * and the dates, so a preview shows exactly what append will publish.
 *
 *   --days N      how many dates to add (default: batchDays in content/config.json)
 *   --start DAY   first new date (default: the day after the last published date)
 *   --dry-run     preview only (content:preview sets this)
 *   --summary     print the checks and distribution but not the question-by-question preview
 */
import { REPO_ROOT, contentPaths } from './lib/paths';
import { appendDays, countQuestions, type AppendOptions } from './lib/publish';

interface Args {
  options: Omit<AppendOptions, 'paths'>;
  summaryOnly: boolean;
}

function parseArgs(argv: string[]): Args {
  const options: Omit<AppendOptions, 'paths'> = {};
  let summaryOnly = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = (): string => {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      i += 1;
      return value;
    };
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--summary') summaryOnly = true;
    else if (arg === '--days') options.days = Number(next());
    else if (arg === '--start') options.start = next();
    else throw new Error(`Unknown option: ${arg}`);
  }
  return { options, summaryOnly };
}

function main(): void {
  const { options, summaryOnly } = parseArgs(process.argv.slice(2));
  const result = appendDays({ ...options, paths: contentPaths() });
  const report = summaryOnly ? (result.report.split('\n## Preview')[0] as string) : result.report;
  console.log(report);
  const total = countQuestions(result.manifests);
  if (options.dryRun) {
    console.log(`Preview only: ${result.dates.length} days (${total} questions), ${result.dates[0]} to ${result.coverageEnd}. Nothing was written.`);
    console.log('Publish exactly this with: npm run content:append -- --days ' + result.dates.length);
  } else {
    console.log(`Published ${result.dates.length} days (${total} questions). Coverage now ends ${result.coverageEnd} (UTC).`);
    for (const file of result.written) console.log(`  wrote ${file.replace(`${REPO_ROOT}/`, '')}`);
  }
}

try {
  main();
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
