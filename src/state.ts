import type { RoundId } from './shared/catalog';
import { isCorrect } from './shared/evaluate';
import type { Question } from './shared/types';

/**
 * Progress lives in this module's memory and nowhere else: no cookies, no
 * localStorage, no sessionStorage, no IndexedDB. Closing or reloading the tab
 * forgets everything, and the same questions start fresh.
 */

/** Ignore "next" for a moment after an answer so a double tap cannot skip the reveal. */
export const ADVANCE_GUARD_MS = 400;

export interface Attempt {
  day: string;
  round: RoundId;
  questions: readonly Question[];
  /** Chosen choice index per answered question. */
  answers: number[];
  /** Index of the question on screen. Equals questions.length when finished. */
  index: number;
  /** True while the answer to the current question is being shown. */
  revealed: boolean;
  /** Clock reading when the current question was answered. */
  answeredAt: number;
}

const attempts = new Map<string, Attempt>();

function attemptKey(day: string, round: RoundId): string {
  return `${day}:${round}`;
}

export function getAttempt(day: string, round: RoundId): Attempt | undefined {
  return attempts.get(attemptKey(day, round));
}

export function startAttempt(day: string, round: RoundId, questions: readonly Question[]): Attempt {
  const existing = getAttempt(day, round);
  if (existing) return existing;
  const attempt: Attempt = { day, round, questions, answers: [], index: 0, revealed: false, answeredAt: 0 };
  attempts.set(attemptKey(day, round), attempt);
  return attempt;
}

export function isFinished(attempt: Attempt): boolean {
  return attempt.index >= attempt.questions.length;
}

export function currentQuestion(attempt: Attempt): Question | undefined {
  return attempt.questions[attempt.index];
}

/**
 * Record the answer to the current question. Returns false, changing nothing,
 * when the question already has an answer: one answer per question, however
 * many times a button is tapped.
 */
export function answer(attempt: Attempt, choice: number, now: number): boolean {
  if (isFinished(attempt) || attempt.revealed) return false;
  if (attempt.answers.length !== attempt.index) return false;
  attempt.answers.push(choice);
  attempt.revealed = true;
  attempt.answeredAt = now;
  return true;
}

/** Move on after a reveal. Returns false when there is nothing to advance from, or it is too soon. */
export function advance(attempt: Attempt, now: number): boolean {
  if (isFinished(attempt) || !attempt.revealed) return false;
  if (now - attempt.answeredAt < ADVANCE_GUARD_MS) return false;
  attempt.index += 1;
  attempt.revealed = false;
  return true;
}

/** One entry per answered question: was it right? */
export function results(attempt: Attempt): boolean[] {
  return attempt.answers.map((choice, i) => isCorrect(attempt.questions[i] as Question, choice));
}

export function score(attempt: Attempt): number {
  return results(attempt).filter(Boolean).length;
}
