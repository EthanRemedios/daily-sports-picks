import { LEAGUES, LEAGUE_INFO, MECHANICS, ROUNDS, ROUND_NAME, STATS, statInfo, type League, type Mechanic } from '../../src/shared/catalog';
import { formatDayShort } from '../../src/shared/dates';
import { correctChoice, distances } from '../../src/shared/evaluate';
import { formatNumber, formatUnits } from '../../src/shared/format';
import { factKeysOf, subjectsOf } from '../../src/shared/keys';
import type { DayManifest, Question } from '../../src/shared/types';
import type { FactStore } from './facts';
import type { ExtrasBundle } from './extras';
import type { Relaxation } from './generate';
import { allQuestions } from './ledger';
import { eraOfSeason } from './rotation';
import type { Issue } from './validate';

/**
 * The review document for a batch: what will be asked on each date, with the
 * answers, followed by how the batch is distributed. Written to be skimmed in
 * a couple of minutes.
 */

const MECHANIC_NAME: Record<Mechanic, string> = {
  more: 'Who had more',
  line: 'Higher or lower',
  closest: 'Closest guess',
};

const TARGET_NAMES: Record<Mechanic, string[]> = {
  more: ['first name', 'second name'],
  line: ['higher', 'lower'],
  closest: ['lowest', 'middle', 'highest'],
};

/** One line that states the question and its answer. */
export function describeQuestion(question: Question): string {
  const stat = statInfo(question.league, question.stat);
  const head = `${question.league.toUpperCase()} ${question.seasonLabel} ${stat.name}`;
  const correct = correctChoice(question);
  switch (question.mechanic) {
    case 'more': {
      const { a, b } = question;
      const winner = correct === 0 ? a : b;
      const gap = Math.abs(a.value - b.value);
      return `Who had more — ${head}: ${a.name} (${formatNumber(a.value)}) or ${b.name} (${formatNumber(b.value)}) → ${winner.name} by ${formatUnits(gap, stat)}`;
    }
    case 'line': {
      const { subject, benchmark } = question;
      const gap = Math.abs(subject.value - benchmark);
      return `Higher or lower — ${head}: ${subject.name} vs benchmark ${formatNumber(benchmark)} → ${correct === 0 ? 'HIGHER' : 'LOWER'} (${formatNumber(subject.value)}, ${formatNumber(gap)} away)`;
    }
    case 'closest': {
      const { subject, options } = question;
      const d = distances(subject.value, options);
      const shown = options.map((option, i) => (i === correct ? `[${formatNumber(option)}]` : formatNumber(option))).join(' / ');
      return `Closest guess — ${head}: ${subject.name} → ${shown} (real ${formatNumber(subject.value)}, off by ${formatNumber(d[correct] as number)})`;
    }
  }
}

function table(header: string[], rows: Array<Array<string | number>>): string {
  const all = [header, ...rows.map((row) => row.map(String))];
  const widths = header.map((_, column) => Math.max(...all.map((row) => (row[column] ?? '').length)));
  const line = (row: string[]): string =>
    `| ${row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column] as number) : cell.padStart(widths[column] as number))).join(' | ')} |`;
  const rule = `| ${widths.map((width, column) => (column === 0 ? '-'.repeat(width) : `${'-'.repeat(width - 1)}:`)).join(' | ')} |`;
  return [line(header), rule, ...all.slice(1).map(line)].join('\n');
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function percent(share: number): string {
  return `${(share * 100).toFixed(1)}%`;
}

export interface BatchSummary {
  questions: number;
  /** mechanic -> count of each correct position */
  positions: Record<Mechanic, number[]>;
  distinctPlayers: number;
  maxPlayerUses: number;
  text: string;
}

export function summarize(manifests: readonly DayManifest[], facts: FactStore): BatchSummary {
  const questions = manifests.flatMap(allQuestions);
  const lines: string[] = [];

  // League by mechanic and by stat
  lines.push('### Questions by league and mechanic', '');
  lines.push(
    table(
      ['League', ...MECHANICS.map((mechanic) => MECHANIC_NAME[mechanic]), 'Total'],
      LEAGUES.map((league) => {
        const own = questions.filter((question) => question.league === league);
        return [LEAGUE_INFO[league].name, ...MECHANICS.map((mechanic) => own.filter((question) => question.mechanic === mechanic).length), own.length];
      }),
    ),
    '',
  );

  lines.push('### Questions by stat and mechanic', '');
  lines.push(
    table(
      ['Stat', ...MECHANICS.map((mechanic) => MECHANIC_NAME[mechanic]), 'Total'],
      LEAGUES.flatMap((league) =>
        STATS[league].map((stat) => {
          const own = questions.filter((question) => question.league === league && question.stat === stat.key);
          return [
            `${LEAGUE_INFO[league].name} ${stat.name}`,
            ...MECHANICS.map((mechanic) => own.filter((question) => question.mechanic === mechanic).length),
            own.length,
          ];
        }),
      ),
    ),
    '',
  );

  // Eras
  const seasonsByLeague = new Map<League, number[]>();
  for (const league of LEAGUES) {
    seasonsByLeague.set(league, [...new Set(facts.records.filter((record) => record.league === league).map((record) => record.season))].sort((x, y) => x - y));
  }
  lines.push('### Questions by era', '');
  lines.push(
    table(
      ['League', 'Oldest third', 'Middle third', 'Newest third', 'Distinct seasons'],
      LEAGUES.map((league) => {
        const seasons = seasonsByLeague.get(league) ?? [];
        const own = questions.filter((question) => question.league === league);
        const eras = [0, 1, 2].map((era) => own.filter((question) => eraOfSeason(seasons, question.season) === era).length);
        return [LEAGUE_INFO[league].name, ...eras, `${new Set(own.map((question) => question.season)).size} of ${seasons.length}`];
      }),
    ),
    '',
  );

  // Correct positions
  const positions = Object.fromEntries(
    MECHANICS.map((mechanic) => {
      const own = questions.filter((question) => question.mechanic === mechanic);
      return [mechanic, TARGET_NAMES[mechanic].map((_, choice) => own.filter((question) => correctChoice(question) === choice).length)];
    }),
  ) as Record<Mechanic, number[]>;
  lines.push('### Where the correct answer sits', '');
  lines.push(
    table(
      ['Mechanic', 'Correct choice', 'Count'],
      MECHANICS.flatMap((mechanic) =>
        TARGET_NAMES[mechanic].map((name, choice) => [MECHANIC_NAME[mechanic], name, positions[mechanic][choice] as number]),
      ),
    ),
    '',
  );

  // Closeness
  const moreGaps: number[] = [];
  const lineGaps: number[] = [];
  const closestOff: number[] = [];
  let exactOptions = 0;
  for (const question of questions) {
    if (question.mechanic === 'more') {
      const high = Math.max(question.a.value, question.b.value);
      moreGaps.push(Math.abs(question.a.value - question.b.value) / high);
    } else if (question.mechanic === 'line') {
      lineGaps.push(Math.abs(question.subject.value - question.benchmark) / question.subject.value);
    } else {
      const d = distances(question.subject.value, question.options);
      const best = Math.min(...d);
      closestOff.push(best / question.subject.value);
      if (best === 0) exactOptions += 1;
    }
  }
  const tight = moreGaps.filter((gap) => gap <= 0.04).length;
  const medium = moreGaps.filter((gap) => gap > 0.04 && gap <= 0.1).length;
  const wide = moreGaps.filter((gap) => gap > 0.1).length;
  lines.push('### How close the calls are', '');
  lines.push(
    `- Who had more: gap between the two totals is at most 4% in ${tight}, 4–10% in ${medium}, over 10% in ${wide} (median ${percent(median(moreGaps))}, widest ${percent(Math.max(0, ...moreGaps))}).`,
    `- Higher or lower: benchmark is a median ${percent(median(lineGaps))} from the real total (nearest ${percent(Math.min(1, ...lineGaps))}, furthest ${percent(Math.max(0, ...lineGaps))}).`,
    `- Closest guess: the nearest option is a median ${percent(median(closestOff))} from the real total; it equals the real total in ${exactOptions} of ${closestOff.length}.`,
    '',
  );

  // Players
  const appearances = questions.flatMap((question) => subjectsOf(question).map((subject) => `${question.league}|${subject.id}|${subject.name}`));
  const perPlayer = [...countBy(appearances, (entry) => entry).entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  const maxPlayerUses = perPlayer[0]?.[1] ?? 0;
  lines.push('### Players', '');
  lines.push(
    `- ${perPlayer.length} different players across ${appearances.length} appearances; nobody appears more than ${maxPlayerUses} times.`,
    `- Most used: ${perPlayer
      .slice(0, 10)
      .map(([entry, count]) => `${entry.split('|')[2]} ×${count}`)
      .join(', ')}.`,
    '',
  );

  // Pool usage: how much room is left before a shortage
  const usedFacts = new Set(questions.flatMap(factKeysOf));
  lines.push('### Fact pool used by these days', '');
  lines.push(
    table(
      ['Stat', 'Facts in pool', 'Shown here'],
      LEAGUES.flatMap((league) =>
        STATS[league].map((stat) => {
          const pool = facts.records.filter((record) => record.league === league && record.stat === stat.key);
          const used = [...usedFacts].filter((key) => key.startsWith(`${league}|${stat.key}|`)).length;
          return [`${LEAGUE_INFO[league].name} ${stat.name}`, pool.length, used];
        }),
      ),
    ),
    '',
  );

  return { questions: questions.length, positions, distinctPlayers: perPlayer.length, maxPlayerUses, text: lines.join('\n') };
}

export function preview(manifests: readonly DayManifest[]): string {
  const lines: string[] = [];
  for (const manifest of manifests) {
    lines.push(`### ${formatDayShort(manifest.date)} (${manifest.date})`, '');
    for (const round of ROUNDS) {
      lines.push(`**${ROUND_NAME[round]}**`, '');
      manifest.rounds[round].forEach((question, i) => {
        lines.push(`${i + 1}. ${describeQuestion(question)}`);
      });
      lines.push('');
    }
  }
  return lines.join('\n');
}

export interface ReportInput {
  manifests: readonly DayManifest[];
  facts: FactStore;
  issues: readonly Issue[];
  relaxations: readonly Relaxation[];
  /** Totals across everything published including this batch. */
  publishedDays: number;
  publishedQuestions: number;
}

export function batchReport(input: ReportInput): string {
  const { manifests } = input;
  const first = manifests[0]?.date ?? '';
  const last = manifests.at(-1)?.date ?? '';
  const summary = summarize(manifests, input.facts);
  const lines: string[] = [];
  lines.push(`# Batch ${first} to ${last}`, '');
  lines.push(`${manifests.length} days, ${summary.questions} questions. Coverage after this batch ends ${last} (UTC).`, '');

  lines.push('## Checks', '');
  if (input.issues.length === 0) {
    lines.push(
      `- All content rules pass for the ${input.publishedDays} published days (${input.publishedQuestions} questions): one correct answer each, complete sources, no repeated meaning, no fact or player twice in a day, matchup cooldown respected, published files unchanged.`,
    );
  } else {
    lines.push(`- ${input.issues.length} problems found:`);
    for (const issue of input.issues.slice(0, 40)) lines.push(`  - [${issue.rule}] ${issue.where}: ${issue.detail}`);
  }
  if (input.relaxations.length === 0) {
    lines.push('- Every slot got the era and answer position the rotation planned.');
  } else {
    lines.push(`- ${input.relaxations.length} slots relaxed a preference (hard rules were not relaxed):`);
    for (const relaxed of input.relaxations) lines.push(`  - ${relaxed.day} ${relaxed.slot}: ${relaxed.what}`);
  }
  lines.push('');

  lines.push('## Distribution', '', summary.text);
  lines.push('## Preview', '', 'Answers are shown. The correct closest-guess option is in [brackets].', '', preview(manifests));
  return `${lines.join('\n').trimEnd()}\n`;
}

/** The review document for a version of the arcade data. */
export function extrasReport(id: string, from: string, bundle: ExtrasBundle, issues: readonly Issue[]): string {
  const { arcade, mystery, party } = bundle;
  const lines: string[] = [];
  lines.push(`# Arcade data ${id}`, '');
  lines.push(
    `Applies from ${from} (UTC). Built from seasons through ${LEAGUES.map((league) => `${LEAGUE_INFO[league].name} ${bundle.through[league]}`).join(', ')}.`,
    '',
  );
  lines.push('## Checks', '');
  if (issues.length === 0) {
    lines.push(
      '- All rules pass: every arcade question has one correct answer and complete sources, no meaning repeats inside the pool or matches a daily question, no total is used twice, every mystery clue equals what the fact records say, and no party hint gives its word away.',
    );
  } else {
    lines.push(`- ${issues.length} problems found:`);
    for (const issue of issues.slice(0, 40)) lines.push(`  - [${issue.rule}] ${issue.where}: ${issue.detail}`);
  }
  lines.push('');

  lines.push('## Sudden Death and Blitz questions', '');
  lines.push(
    table(
      ['League', ...MECHANICS.map((mechanic) => MECHANIC_NAME[mechanic]), 'Total'],
      LEAGUES.map((league) => {
        const own = arcade.questions.filter((question) => question.league === league);
        return [LEAGUE_INFO[league].name, ...MECHANICS.map((mechanic) => own.filter((question) => question.mechanic === mechanic).length), own.length];
      }),
    ),
    '',
  );
  const players = new Map<string, number>();
  for (const question of arcade.questions) for (const subject of subjectsOf(question)) players.set(`${question.league}|${subject.name}`, (players.get(`${question.league}|${subject.name}`) ?? 0) + 1);
  lines.push(
    `${arcade.questions.length} questions, ${players.size} different players, nobody more than ${Math.max(0, ...players.values())} times. Blitz uses the ${arcade.questions.filter((question) => question.mechanic !== 'closest').length} two-choice questions.`,
    '',
  );
  for (const league of LEAGUES) {
    lines.push(`**${LEAGUE_INFO[league].name}**`, '');
    arcade.questions.filter((question) => question.league === league).forEach((question, i) => lines.push(`${i + 1}. ${describeQuestion(question)}`));
    lines.push('');
  }

  lines.push('## Mystery players', '');
  for (const league of LEAGUES) {
    const data = mystery.leagues[league];
    lines.push(`**${LEAGUE_INFO[league].name}** (${data.players.length} mystery players, ${data.names.length} names can be guessed)`, '');
    for (const player of data.players) {
      const best = player.best.line.map((entry) => `${formatNumber(entry.value)} ${statInfo(league, entry.stat).name}`).join(', ');
      const leads = player.leads.map((entry) => `${statInfo(league, entry.stat).name} ×${entry.times}`).join(', ') || 'none';
      lines.push(`- ${player.name} (${player.initials}): ${player.position}; ${player.first} to ${player.last}, ${player.seasons} seasons; ${player.teams.join(', ')}; best ${player.best.season}: ${best}; led: ${leads}`);
    }
    lines.push('');
  }

  lines.push('## Imposter words', '');
  const groups = new Map<string, string[]>();
  for (const entry of party.words) groups.set(`${entry.group} (hint: ${entry.hint})`, [...(groups.get(`${entry.group} (hint: ${entry.hint})`) ?? []), entry.word]);
  for (const [group, words] of groups) lines.push(`- ${group}: ${words.join(', ')}`);
  lines.push('');
  return `${lines.join('\n').trimEnd()}\n`;
}
