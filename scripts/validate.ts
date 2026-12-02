/**
 * npm run content:validate [-- --summary]
 *
 * Checks every published day against every content rule: one correct answer
 * per question, complete sources, no repeated meaning, no fact or player twice
 * in a day, matchup cooldown, round make-up, and that no published file has
 * changed since it was written. Exits with code 1 if anything is wrong.
 */
import { loadFacts } from './lib/facts';
import { loadLedger } from './lib/ledger';
import { contentPaths } from './lib/paths';
import { summarize } from './lib/report';
import { formatIssues, readIndex, readPublished, readPublishedExtras, validateContent } from './lib/validate';

function main(): void {
  const showSummary = process.argv.includes('--summary');
  const paths = contentPaths();
  const facts = loadFacts(paths);
  const days = readPublished(paths);
  const ledger = loadLedger(paths);
  const extras = readPublishedExtras(paths);
  const result = validateContent({ days, index: readIndex(paths), ledger, facts, extras });

  const first = days[0]?.day ?? 'none';
  const last = days.at(-1)?.day ?? 'none';
  console.log(`Published: ${result.days} days, ${result.questions} questions, ${first} to ${last} (UTC).`);
  console.log(`Fact records in the repository: ${facts.records.length}. Facts behind published questions: ${result.factsChecked}.`);
  const versions = Object.entries(ledger.extras ?? {}).map(([id, entry]) => `${id} from ${entry.from} (${entry.arcade.length} arcade questions)`);
  console.log(`Arcade data: ${versions.length > 0 ? versions.join(', ') : 'none published'}.`);

  if (showSummary && days.length > 0) {
    console.log(`\n${summarize(days.map((day) => day.manifest), facts).text}`);
  }

  if (result.issues.length > 0) {
    console.error(`\n${result.issues.length} problems:\n${formatIssues(result.issues, 200)}`);
    process.exitCode = 1;
    return;
  }
  console.log('All content rules pass.');
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
