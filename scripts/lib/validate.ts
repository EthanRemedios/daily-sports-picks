import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEAGUES, MECHANICS, QUESTIONS_PER_ROUND, ROUNDS, SCOPE, STATS, isLeague, type League } from '../../src/shared/catalog';
import { daysBetween, isDay } from '../../src/shared/dates';
import { problemsWith } from '../../src/shared/evaluate';
import { factKeysOf, keyOf, matchupOf, subjectsOf } from '../../src/shared/keys';
import type { DayIndex, DayManifest, Question } from '../../src/shared/types';
import { factProblems, type FactRecord, type FactStore } from './facts';
import { ledgerDay, type Ledger } from './ledger';
import { readJsonIfExists, sha256, type ContentPaths } from './paths';
import { TUNING } from './tuning';

/**
 * One function, validateContent(), holds every rule for published content.
 * The generator runs it on old plus new days before writing anything, the
 * `content:validate` command runs it on the repository, and the test suite
 * runs it on every launch question.
 */

export interface PublishedDay {
  day: string;
  /** Exact bytes of the day file. */
  text: string;
  manifest: DayManifest;
}

export interface ContentSnapshot {
  days: PublishedDay[];
  index: DayIndex | null;
  ledger: Ledger;
  facts: FactStore;
}

export interface Issue {
  where: string;
  rule: string;
  detail: string;
}

export interface ValidationResult {
  issues: Issue[];
  days: number;
  questions: number;
  factsChecked: number;
}

/** Read everything that is published from disk. */
export function readPublished(paths: ContentPaths): PublishedDay[] {
  if (!existsSync(paths.daysDir)) return [];
  return readdirSync(paths.daysDir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const text = readFileSync(join(paths.daysDir, name), 'utf8');
      return { day: name.replace(/\.json$/, ''), text, manifest: JSON.parse(text) as DayManifest };
    });
}

export function readIndex(paths: ContentPaths): DayIndex | null {
  return readJsonIfExists<DayIndex>(paths.index);
}

export function validateContent(snapshot: ContentSnapshot): ValidationResult {
  const issues: Issue[] = [];
  const add = (where: string, rule: string, detail: string): void => {
    issues.push({ where, rule, detail });
  };
  const { facts, ledger } = snapshot;
  const days = [...snapshot.days].sort((x, y) => x.day.localeCompare(y.day));

  const keyOwner = new Map<string, string>();
  const matchupDays = new Map<string, Array<{ day: string; id: string }>>();
  let questionCount = 0;
  let factsChecked = 0;

  for (const published of days) {
    const { day, manifest, text } = published;
    if (!isDay(day)) add(day, 'file name', 'day file is not named YYYY-MM-DD.json');
    if (manifest.v !== 1) add(day, 'schema', `unsupported version ${String(manifest.v)}`);
    if (manifest.date !== day) add(day, 'schema', `file says date ${manifest.date}`);
    if (!text.endsWith('\n') || text.includes('\r')) add(day, 'bytes', 'file must use LF line endings and end with a newline');

    const roundIds = Object.keys(manifest.rounds ?? {}).sort();
    if (roundIds.join(',') !== [...ROUNDS].sort().join(',')) {
      add(day, 'rounds', `expected rounds ${ROUNDS.join(', ')}, found ${roundIds.join(', ')}`);
      continue;
    }

    const dayFacts = new Map<string, string>();
    const dayPlayers = new Map<string, string>();

    for (const round of ROUNDS) {
      const questions = manifest.rounds[round];
      const where = `${day} ${round}`;
      if (questions.length !== QUESTIONS_PER_ROUND) {
        add(where, 'round size', `has ${questions.length} questions, expected ${QUESTIONS_PER_ROUND}`);
      }
      const mechanics = questions.map((question) => question.mechanic).sort();
      if (mechanics.join(',') !== [...MECHANICS].sort().join(',')) {
        add(where, 'mechanics', `each round uses every mechanic once; found ${mechanics.join(', ')}`);
      }
      const leagues = questions.map((question) => question.league);
      if (round === 'mixed') {
        if ([...leagues].sort().join(',') !== [...LEAGUES].sort().join(',')) {
          add(where, 'mixed coverage', `needs one question per league; found ${leagues.join(', ')}`);
        }
      } else if (!leagues.every((league) => league === round)) {
        add(where, 'league round', `every question must be ${round}; found ${leagues.join(', ')}`);
      }

      questions.forEach((question, i) => {
        questionCount += 1;
        const at = `${where} ${i + 1}`;
        if (question.id !== `${day}:${round}:${i + 1}`) add(at, 'id', `unexpected id ${question.id}`);
        checkQuestion(question, at, manifest, facts, add);
        factsChecked += subjectsOf(question).length;

        const key = safeKey(question);
        if (key) {
          const owner = keyOwner.get(key);
          if (owner) add(at, 'semantic duplicate', `same meaning as ${owner}: ${key}`);
          else keyOwner.set(key, question.id);
        }

        for (const fact of safeFactKeys(question)) {
          const seen = dayFacts.get(fact);
          if (seen) add(at, 'same-day fact reuse', `${fact} is also used by ${seen}`);
          else dayFacts.set(fact, question.id);
        }
        for (const subject of subjectsOf(question)) {
          const ref = `${question.league}:${subject.id}`;
          const seen = dayPlayers.get(ref);
          if (seen) add(at, 'same-day player reuse', `${subject.name} also appears in ${seen}`);
          else dayPlayers.set(ref, question.id);
        }

        const matchup = question.mechanic === 'more' ? matchupOf(question) : null;
        if (matchup) {
          const list = matchupDays.get(matchup) ?? [];
          for (const earlier of list) {
            const gap = Math.abs(daysBetween(earlier.day, day));
            if (gap <= TUNING.matchupCooldownDays) {
              add(at, 'matchup cooldown', `same two players as ${earlier.id}, ${gap} days apart`);
            }
          }
          list.push({ day, id: question.id });
          matchupDays.set(matchup, list);
        }
      });
    }

    // Immutability: the ledger remembers the hash of every published file.
    const entry = ledger.days[day];
    if (!entry) {
      add(day, 'ledger', 'published day is missing from content/ledger.json');
    } else {
      if (entry.sha256 !== sha256(text)) {
        add(day, 'immutability', 'day file differs from the version recorded when it was published');
      }
      const expected = ledgerDay(manifest, entry.sha256);
      if (JSON.stringify(expected.questions) !== JSON.stringify(entry.questions)) {
        add(day, 'ledger', 'ledger entry does not match the questions in the day file');
      }
    }
  }

  for (const day of Object.keys(ledger.days)) {
    if (!days.some((published) => published.day === day)) {
      add(day, 'ledger', 'ledger lists a day that has no published file');
    }
  }

  const published = days.map((entry) => entry.day);
  if (!snapshot.index) {
    if (published.length > 0) add('index.json', 'index', 'missing');
  } else {
    if (snapshot.index.v !== 1) add('index.json', 'index', `unsupported version ${String(snapshot.index.v)}`);
    if (JSON.stringify(snapshot.index.days) !== JSON.stringify(published)) {
      add('index.json', 'index', 'does not list exactly the published day files, in order');
    }
  }
  for (let i = 1; i < published.length; i += 1) {
    const gap = daysBetween(published[i - 1] as string, published[i] as string);
    if (gap !== 1) add(published[i] as string, 'coverage', `gap of ${gap} days after ${published[i - 1]}`);
  }

  return { issues, days: days.length, questions: questionCount, factsChecked };
}

function safeKey(question: Question): string | null {
  try {
    return keyOf(question);
  } catch {
    return null;
  }
}

function safeFactKeys(question: Question): string[] {
  try {
    return factKeysOf(question);
  } catch {
    return [];
  }
}

function checkQuestion(
  question: Question,
  at: string,
  manifest: DayManifest,
  facts: FactStore,
  add: (where: string, rule: string, detail: string) => void,
): void {
  if (!isLeague(question.league)) {
    add(at, 'schema', `unknown league ${String(question.league)}`);
    return;
  }
  const league: League = question.league;
  const stat = STATS[league].find((entry) => entry.key === question.stat);
  if (!stat) add(at, 'schema', `unknown stat ${question.stat}`);
  else if (stat.unit !== question.unit) add(at, 'unit', `unit "${question.unit}" should be "${stat.unit}"`);
  if (question.scope !== SCOPE) add(at, 'scope', `scope must be ${SCOPE}`);
  if (!question.seasonLabel) add(at, 'season', 'season label is missing');
  if (!Number.isInteger(question.season)) add(at, 'season', 'season id is missing');

  for (const problem of problemsWith(question)) add(at, 'unique correct answer', problem);

  const key = safeKey(question);
  if (!key) add(at, 'canonical key', 'cannot build a canonical key (repeated or missing subject)');
  else if (key !== question.key) add(at, 'canonical key', `stored key ${question.key} should be ${key}`);

  const source = manifest.sources?.[question.source];
  if (!source) add(at, 'source', `source "${question.source}" is not described in the day file`);
  else if (!source.name || !source.license || !/^https:\/\//.test(source.url ?? '')) {
    add(at, 'source', `source "${question.source}" needs a name, license and https link`);
  }

  // Every number on screen must be a recorded fact with complete provenance.
  const records: FactRecord[] = [];
  const factKeys = safeFactKeys(question);
  subjectsOf(question).forEach((subject, i) => {
    const record = facts.byKey.get(factKeys[i] ?? '');
    if (!record) {
      add(at, 'source completeness', `no fact record for ${subject.name} (${factKeys[i] ?? 'no key'})`);
      return;
    }
    records.push(record);
    for (const problem of factProblems(record, facts.sources)) add(at, 'source completeness', `${subject.name}: ${problem}`);
    if (record.value !== subject.value) {
      add(at, 'value', `${subject.name} shows ${subject.value}, the fact record says ${record.value}`);
    }
    if (record.player !== subject.name) add(at, 'name', `"${subject.name}" should be "${record.player}"`);
    if (record.source !== question.source) add(at, 'source', `fact comes from ${record.source}, question cites ${question.source}`);
    if (record.seasonLabel !== question.seasonLabel) add(at, 'season', 'season label differs from the fact record');
    if (Boolean(record.combined) !== Boolean(subject.combined)) add(at, 'value', `${subject.name}: combined-total flag differs`);
  });

  if (question.mechanic === 'more' && records.length === 2) {
    const [x, y] = records as [FactRecord, FactRecord];
    if (!x.role || x.role !== y.role || x.role === 'unknown') {
      add(at, 'comparable roles', `${x.player} (${x.role}) and ${y.player} (${y.role}) are not the same role`);
    }
    const high = Math.max(x.value, y.value);
    if ((high - Math.min(x.value, y.value)) / high > TUNING.moreMaxGap + 1e-9) {
      add(at, 'close call', 'totals are further apart than the allowed gap');
    }
  }
}

export function formatIssues(issues: readonly Issue[], limit = 40): string {
  const lines = issues.slice(0, limit).map((issue) => `  [${issue.rule}] ${issue.where}: ${issue.detail}`);
  if (issues.length > limit) lines.push(`  … and ${issues.length - limit} more`);
  return lines.join('\n');
}
