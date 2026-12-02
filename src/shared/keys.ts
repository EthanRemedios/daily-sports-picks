import type { League, Scope } from './catalog';
import type { Question, Subject } from './types';

/**
 * Canonical keys describe what a question is about, never how it is asked.
 *
 * Two questions with the same key ask about the same numbers: a reversed pair,
 * a reworded prompt, a different benchmark or reshuffled options all collapse
 * to one key. The mechanic is deliberately not part of the key.
 */
export function canonicalKey(
  league: League,
  stat: string,
  scope: Scope,
  season: number,
  subjectIds: readonly string[],
): string {
  if (subjectIds.length === 0) throw new Error('A canonical key needs at least one subject');
  const ids = [...subjectIds].sort();
  if (new Set(ids).size !== ids.length) throw new Error('A canonical key cannot repeat a subject');
  return [league, stat, scope, season, ids.join('+')].join('|');
}

/** One player's one season total for one stat. Equals the canonical key of a single-subject question. */
export function factKey(league: League, stat: string, scope: Scope, season: number, playerId: string): string {
  return canonicalKey(league, stat, scope, season, [playerId]);
}

/** Two players facing each other, regardless of stat or season. */
export function matchupKey(league: League, idA: string, idB: string): string {
  if (idA === idB) throw new Error('A matchup needs two different players');
  return `${league}|${[idA, idB].sort().join('+')}`;
}

export function subjectsOf(question: Question): Subject[] {
  return question.mechanic === 'more' ? [question.a, question.b] : [question.subject];
}

export function keyOf(question: Question): string {
  return canonicalKey(
    question.league,
    question.stat,
    question.scope,
    question.season,
    subjectsOf(question).map((subject) => subject.id),
  );
}

export function factKeysOf(question: Question): string[] {
  return subjectsOf(question).map((subject) =>
    factKey(question.league, question.stat, question.scope, question.season, subject.id),
  );
}

export function matchupOf(question: Question): string | null {
  return question.mechanic === 'more' ? matchupKey(question.league, question.a.id, question.b.id) : null;
}
