import type { League, Mechanic } from '../../src/shared/catalog';
import { daysBetween } from '../../src/shared/dates';
import { factKeysOf, keyOf, matchupKey, subjectsOf } from '../../src/shared/keys';
import type { DayManifest, Question } from '../../src/shared/types';
import { readJsonIfExists, type ContentPaths } from './paths';
import { TUNING } from './tuning';

/**
 * content/ledger.json is the content history. It lives in the repository and
 * knows nothing about visitors. For every published date it stores the
 * SHA-256 of the day file (so any later edit is detected) and the meaning key
 * and subjects of every question (so nothing is ever repeated).
 */

export interface LedgerQuestion {
  id: string;
  key: string;
  mechanic: Mechanic;
  league: League;
  subjects: string[];
}

export interface LedgerDay {
  sha256: string;
  questions: LedgerQuestion[];
}

/** One published version of the arcade data (see scripts/lib/extras.ts). */
export interface LedgerExtras {
  /** First UTC day this version applies to. */
  from: string;
  /** Latest season per league the version was built from. */
  through: Record<League, number>;
  /** File name -> SHA-256 of the published file. */
  files: Record<string, string>;
  /** Meaning keys of the arcade questions, so daily lineups never repeat one. */
  arcade: Array<{ id: string; key: string }>;
}

export interface Ledger {
  v: 1;
  days: Record<string, LedgerDay>;
  extras?: Record<string, LedgerExtras>;
}

export function emptyLedger(): Ledger {
  return { v: 1, days: {} };
}

export function loadLedger(paths: ContentPaths): Ledger {
  return readJsonIfExists<Ledger>(paths.ledger) ?? emptyLedger();
}

export function ledgerQuestion(question: Question): LedgerQuestion {
  return {
    id: question.id,
    key: keyOf(question),
    mechanic: question.mechanic,
    league: question.league,
    subjects: subjectsOf(question).map((subject) => subject.id),
  };
}

export function allQuestions(manifest: DayManifest): Question[] {
  return Object.values(manifest.rounds).flat();
}

export function ledgerDay(manifest: DayManifest, sha: string): LedgerDay {
  return { sha256: sha, questions: allQuestions(manifest).map(ledgerQuestion) };
}

/** One question per line: easy to read, small diffs when a batch is appended. */
export function serializeLedger(ledger: Ledger): string {
  const days = Object.keys(ledger.days).sort();
  const blocks = days.map((day) => {
    const entry = ledger.days[day] as LedgerDay;
    const questions = entry.questions.map((question) => `        ${JSON.stringify(question)}`).join(',\n');
    return `    ${JSON.stringify(day)}: {\n      "sha256": ${JSON.stringify(entry.sha256)},\n      "questions": [\n${questions}\n      ]\n    }`;
  });
  const versions = Object.keys(ledger.extras ?? {}).sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));
  const extras = versions.map((id) => {
    const entry = (ledger.extras as Record<string, LedgerExtras>)[id] as LedgerExtras;
    const keys = entry.arcade.map((question) => `        ${JSON.stringify(question)}`).join(',\n');
    return `    ${JSON.stringify(id)}: {\n      "from": ${JSON.stringify(entry.from)},\n      "through": ${JSON.stringify(entry.through)},\n      "files": ${JSON.stringify(entry.files)},\n      "arcade": [\n${keys}\n      ]\n    }`;
  });
  const tail = versions.length > 0 ? `,\n  "extras": {\n${extras.join(',\n')}\n  }` : '';
  return `{\n  "v": 1,\n  "days": {\n${blocks.join(',\n')}\n  }${tail}\n}\n`;
}

/** Every meaning used by a daily lineup. */
export function dailyKeys(ledger: Ledger): Set<string> {
  const keys = new Set<string>();
  for (const day of Object.values(ledger.days)) for (const question of day.questions) keys.add(question.key);
  return keys;
}

/** Every meaning used by any version of the arcade pool. */
export function arcadeKeys(ledger: Ledger): Set<string> {
  const keys = new Set<string>();
  for (const version of Object.values(ledger.extras ?? {})) for (const question of version.arcade) keys.add(question.key);
  return keys;
}

export function latestExtras(ledger: Ledger): { id: string; entry: LedgerExtras } | null {
  const ids = Object.keys(ledger.extras ?? {}).sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));
  const id = ids.at(-1);
  return id ? { id, entry: (ledger.extras as Record<string, LedgerExtras>)[id] as LedgerExtras } : null;
}

export function playerRef(league: League, playerId: string): string {
  return `${league}:${playerId}`;
}

/** Everything the generator needs to know about the past, built from the ledger. */
export class History {
  readonly usedKeys = new Set<string>();
  /** fact key -> days it was shown */
  readonly factDays = new Map<string, string[]>();
  /** matchup key -> days it was used */
  readonly matchupDays = new Map<string, string[]>();
  /** league:playerId -> days the player appeared */
  readonly playerDays = new Map<string, string[]>();
  lastDay: string | null = null;

  static fromLedger(ledger: Ledger): History {
    const history = new History();
    for (const day of Object.keys(ledger.days).sort()) {
      for (const question of (ledger.days[day] as LedgerDay).questions) {
        history.record(day, {
          key: question.key,
          league: question.league,
          subjects: question.subjects,
          factKeys: factKeysFromKey(question.key),
        });
      }
    }
    // Arcade questions are published content too: a daily lineup must not repeat their meaning.
    for (const key of arcadeKeys(ledger)) history.usedKeys.add(key);
    return history;
  }

  recordQuestion(day: string, question: Question): void {
    this.record(day, {
      key: keyOf(question),
      league: question.league,
      subjects: subjectsOf(question).map((subject) => subject.id),
      factKeys: factKeysOf(question),
    });
  }

  private record(day: string, entry: { key: string; league: League; subjects: string[]; factKeys: string[] }): void {
    this.usedKeys.add(entry.key);
    for (const fact of entry.factKeys) push(this.factDays, fact, day);
    for (const id of entry.subjects) push(this.playerDays, playerRef(entry.league, id), day);
    if (entry.subjects.length === 2) {
      push(this.matchupDays, matchupKey(entry.league, entry.subjects[0] as string, entry.subjects[1] as string), day);
    }
    if (!this.lastDay || day > this.lastDay) this.lastDay = day;
  }

  /** True when the two players met within the cooldown before `day` (or after it). */
  matchupCoolingDown(league: League, idA: string, idB: string, day: string): boolean {
    const days = this.matchupDays.get(matchupKey(league, idA, idB));
    if (!days) return false;
    return days.some((used) => Math.abs(daysBetween(used, day)) <= TUNING.matchupCooldownDays);
  }

  /** Days since the player last appeared before `day`, or Infinity. */
  daysSincePlayer(league: League, playerId: string, day: string): number {
    const days = this.playerDays.get(playerRef(league, playerId));
    if (!days || days.length === 0) return Number.POSITIVE_INFINITY;
    let best = Number.POSITIVE_INFINITY;
    for (const used of days) {
      const gap = daysBetween(used, day);
      if (gap >= 0 && gap < best) best = gap;
    }
    return best;
  }

  /** How often the player appeared in the window of days ending the day before `day`. */
  playerUsesWithin(league: League, playerId: string, day: string, windowDays: number): number {
    const days = this.playerDays.get(playerRef(league, playerId));
    if (!days) return 0;
    return days.filter((used) => {
      const gap = daysBetween(used, day);
      return gap > 0 && gap <= windowDays;
    }).length;
  }

  factWasUsed(fact: string): boolean {
    return this.factDays.has(fact);
  }
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** "league|stat|scope|season|a+b" -> one fact key per subject. */
export function factKeysFromKey(key: string): string[] {
  const parts = key.split('|');
  if (parts.length !== 5) throw new Error(`Not a canonical key: ${key}`);
  const ids = (parts[4] as string).split('+');
  return ids.map((id) => [...parts.slice(0, 4), id].join('|'));
}
