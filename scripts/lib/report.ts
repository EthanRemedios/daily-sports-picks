import { LEAGUES, LEAGUE_INFO, MECHANICS, ROUNDS, ROUND_NAME, STATS, statInfo, type League, type Mechanic } from '../../src/shared/catalog';
import { formatDayShort } from '../../src/shared/dates';
import { correctChoice, distances } from '../../src/shared/evaluate';
import { formatNumber, formatUnits } from '../../src/shared/format';
import { GAME_CYCLE, onBoard } from '../../src/shared/games';
import { PACKS, PACK_SETS, PACK_SET_SIZE, packSets } from '../../src/shared/packs';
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
  lines.push(`# Arcade and daily-game data ${id}`, '');
  lines.push(
    `Applies from ${from} (UTC). Built from seasons through ${LEAGUES.map((league) => `${LEAGUE_INFO[league].name} ${bundle.through[league]}`).join(', ')}.`,
    '',
  );
  lines.push('## Checks', '');
  if (issues.length === 0) {
    lines.push(
      '- All rules pass: every arcade question has one correct answer and complete sources, no meaning repeats inside the pool or matches a daily question, no total is used twice, every mystery clue equals what the fact records say, and no party hint gives its word away.',
      '- Daily games: every Deep Cuts board equals the fact records and is whole, every Squads grid has exactly one solution, every Blind Rank and Bust card is a fact record, every Bust target can be reached exactly, every Nameplate clue equals the fact records, and no two games give each other away on the same day.',
      '- Packs: the pool fills every themed pack, with no player twice in a set, and every weekday has exactly one pack.',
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
    // The number after # is the question's id in the pool; the packs further down refer to it.
    arcade.questions.filter((question) => question.league === league).forEach((question, i) => lines.push(`${i + 1}. #${question.id.replace(/^arcade:[^:]+:/, '')} ${describeQuestion(question)}`));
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

  // ---- the five daily games: every puzzle, in the order the days will get them
  const { cuts, squads, rank, bust, nameplate } = bundle;
  lines.push('## Daily games', '');
  lines.push(`Each list runs ${GAME_CYCLE} days from ${from} and then starts again. Day 1 is ${from}.`, '');

  lines.push('### Deep Cuts', '');
  lines.push(`${cuts.boards.length} season leaderboards: ${LEAGUES.map((league) => `${LEAGUE_INFO[league].name} ${cuts.boards.filter((board) => board.league === league).length}`).join(', ')}. One per league each day; a board is the top ten plus anyone tied with tenth.`, '');
  for (let day = 0; day < Math.min(GAME_CYCLE, 14); day += 1) {
    lines.push(`**Day ${day + 1}**`, '');
    for (const league of LEAGUES) {
      const board = cuts.boards[cuts.order[league]?.[day] as number];
      if (!board) continue;
      const rows = onBoard(board).map((row) => `${row.place}${row.tied ? '=' : ''} ${cuts.names[league][row.name]} ${formatNumber(row.value)} (${row.points})`);
      lines.push(`- ${board.seasonLabel} ${LEAGUE_INFO[league].name} ${statInfo(league, board.stat).name}: ${rows.join('; ')}`);
    }
    lines.push('');
  }
  lines.push(`Days 15 to ${GAME_CYCLE} follow the same pattern; the full order is in cuts.json.`, '');

  lines.push('### Squads', '');
  const kinds = countBy(squads.puzzles.flatMap((puzzle) => puzzle.groups), (group) => group.rule.kind);
  lines.push(`${squads.puzzles.length} grids. Kinds of group: ${[...kinds.entries()].sort((x, y) => y[1] - x[1]).map(([kind, count]) => `${kind} ${count}`).join(', ')}.`, '');
  squads.puzzles.forEach((puzzle, day) => {
    lines.push(`**Day ${day + 1}** (${puzzle.scope === 'mixed' ? 'mixed' : LEAGUE_INFO[puzzle.scope].name})`, '');
    for (const group of puzzle.groups) lines.push(`- ${group.label}: ${group.members.join(', ')}`);
    lines.push('');
  });

  lines.push('### Blind Rank', '');
  rank.puzzles.forEach((puzzle, day) => {
    const stat = statInfo(puzzle.league, puzzle.stat).name;
    lines.push(`${day + 1}. ${LEAGUE_INFO[puzzle.league].name} ${stat}, as dealt: ${puzzle.cards.map((card) => `${card.name} ${card.seasonLabel} (${formatNumber(card.value)})`).join('; ')}`);
  });
  lines.push('');

  lines.push('### Bust', '');
  bust.puzzles.forEach((puzzle, day) => {
    const stat = statInfo(puzzle.league, puzzle.stat).name;
    lines.push(`${day + 1}. ${LEAGUE_INFO[puzzle.league].name} ${stat}, target ${formatNumber(puzzle.target)}: ${puzzle.cards.map((card) => `${card.name} ${card.seasonLabel} (${formatNumber(card.value)})`).join('; ')}`);
  });
  lines.push('');

  lines.push('### Nameplate', '');
  nameplate.entries.forEach((entry, day) => {
    lines.push(`${day + 1}. ${entry.answer}: ${entry.name}, ${LEAGUE_INFO[entry.league].name} ${entry.position.toLowerCase()}, ${entry.first} to ${entry.last}; ${entry.teams.join(', ')}`);
  });
  lines.push('');

  // ---- themed packs: rules over the arcade pool, so what they deal is listed here for review
  const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  lines.push('## Themed packs and daily specials', '');
  lines.push(
    `A pack is a rule that picks questions out of the ${arcade.questions.length} above, so it has no file of its own. Each pack is played in ${PACK_SETS} sets of ${PACK_SET_SIZE}, and on its weekday five of its questions are that day’s special. A question can sit in more than one pack.`,
    '',
  );
  lines.push(
    table(
      ['Pack', 'Weekday', 'Covers', 'Questions that fit', 'Sets'],
      PACKS.map((pack) => [pack.name, WEEKDAY[pack.weekday] ?? '', pack.blurb, arcade.questions.filter((question) => pack.match(question)).length, packSets(arcade.questions, arcade.id, pack).length]),
    ),
    '',
  );
  for (const pack of PACKS) {
    lines.push(`**${pack.name}**`, '');
    packSets(arcade.questions, arcade.id, pack).forEach((set, at) => {
      lines.push(`- Set ${at + 1}: ${set.map((question) => question.id.replace(/^arcade:[^:]+:/, '#')).join(', ')}`);
    });
    lines.push('');
  }
  lines.push('Numbers are the question ids in the pool above. The special for a date is five of the pack’s questions, moving on each week and skipping anything that would show a total from that day’s four rounds; `npm run content:validate` checks every published day.', '');
  return `${lines.join('\n').trimEnd()}\n`;
}
