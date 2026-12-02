import type { RoundId } from './shared/catalog';
import { choiceCount, isCorrect } from './shared/evaluate';
import type { Question } from './shared/types';
import { onErase } from './store';

/**
 * A round in progress. This module only holds the rules; what is remembered
 * between visits is handed in by the screen (see store.ts), so the rules can
 * be tested without a browser.
 */

/** Ignore "next" for a moment after an answer so a double tap cannot skip the reveal. */
export const ADVANCE_GUARD_MS = 400;

/** One go at a list of questions: a daily round, the day's special, a set from a pack. */
export interface Sitting {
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

/** A daily round in progress. */
export interface Attempt extends Sitting {
  day: string;
  round: RoundId;
}

/**
 * A sitting that carries on from `saved`, the answers given on an earlier
 * visit: play resumes at the first question without one. Answers that do not
 * fit the questions are dropped rather than trusted.
 */
export function newSitting(questions: readonly Question[], saved: readonly number[] = []): Sitting {
  const answers: number[] = [];
  for (const choice of saved.slice(0, questions.length)) {
    const question = questions[answers.length] as Question;
    if (!Number.isInteger(choice) || choice < 0 || choice >= choiceCount(question)) break;
    answers.push(choice);
  }
  return { questions, answers, index: answers.length, revealed: false, answeredAt: 0 };
}

const attempts = new Map<string, Attempt>();

function attemptKey(day: string, round: RoundId): string {
  return `${day}:${round}`;
}

export function getAttempt(day: string, round: RoundId): Attempt | undefined {
  return attempts.get(attemptKey(day, round));
}

/**
 * The attempt for a round. `saved` is the answers given on an earlier visit,
 * if any (see newSitting).
 */
export function startAttempt(day: string, round: RoundId, questions: readonly Question[], saved: readonly number[] = []): Attempt {
  const existing = getAttempt(day, round);
  if (existing) return existing;
  const attempt: Attempt = { ...newSitting(questions, saved), day, round };
  attempts.set(attemptKey(day, round), attempt);
  return attempt;
}

/** What is kept for a round between visits: the answers, and whether each was right (so a tile can show the squares without the questions). */
export interface RoundSaved {
  answers: number[];
  hits: boolean[];
}

/** The id a round is saved and counted under. */
export function roundRecord(round: RoundId): string {
  return `round:${round}`;
}

/** Forget every attempt held in memory. Happens when the saved records are erased. */
export function forgetAttempts(): void {
  attempts.clear();
}
onErase(forgetAttempts);

export function isFinished(attempt: Sitting): boolean {
  return attempt.index >= attempt.questions.length;
}

export function currentQuestion(attempt: Sitting): Question | undefined {
  return attempt.questions[attempt.index];
}

/**
 * Record the answer to the current question. Returns false, changing nothing,
 * when the question already has an answer: one answer per question, however
 * many times a button is tapped.
 */
export function answer(attempt: Sitting, choice: number, now: number): boolean {
  if (isFinished(attempt) || attempt.revealed) return false;
  if (attempt.answers.length !== attempt.index) return false;
  attempt.answers.push(choice);
  attempt.revealed = true;
  attempt.answeredAt = now;
  return true;
}

/** Move on after a reveal. Returns false when there is nothing to advance from, or it is too soon. */
export function advance(attempt: Sitting, now: number): boolean {
  if (isFinished(attempt) || !attempt.revealed) return false;
  if (now - attempt.answeredAt < ADVANCE_GUARD_MS) return false;
  attempt.index += 1;
  attempt.revealed = false;
  return true;
}

/** One entry per answered question: was it right? */
export function results(attempt: Sitting): boolean[] {
  return attempt.answers.map((choice, i) => isCorrect(attempt.questions[i] as Question, choice));
}

export function score(attempt: Sitting): number {
  return results(attempt).filter(Boolean).length;
}
