import { isCorrect } from '../shared/evaluate';
import type { Question } from '../shared/types';

/**
 * Blitz: as many correct answers as possible before the clock runs out.
 * The clock never stops. A correct answer moves on almost at once; a miss
 * holds the right answer on screen a little longer, and that pause is the
 * price of guessing.
 */
export const BLITZ_SECONDS = [30, 60, 90] as const;
export const BLITZ_DEFAULT_SECONDS = 60;
export const HIT_PAUSE_MS = 450;
export const MISS_PAUSE_MS = 1300;

export interface BlitzAnswer {
  question: Question;
  choice: number;
  hit: boolean;
}

export interface BlitzRun {
  day: string;
  practice: boolean;
  deck: readonly Question[];
  seconds: number;
  /** Clock reading when the run started, or null before the start. */
  startedAt: number | null;
  index: number;
  correct: number;
  log: BlitzAnswer[];
  /** While now < lockedUntil, the last answer is being shown and taps are ignored. */
  lockedUntil: number;
  over: boolean;
}

export function newBlitz(day: string, deck: readonly Question[], practice: boolean, seconds: number = BLITZ_DEFAULT_SECONDS): BlitzRun {
  return { day, practice, deck, seconds, startedAt: null, index: 0, correct: 0, log: [], lockedUntil: 0, over: false };
}

export function startBlitz(run: BlitzRun, now: number): void {
  if (run.startedAt === null && !run.over) run.startedAt = now;
}

/** Milliseconds left on the clock. The full time before the start, zero after the end. */
export function timeLeft(run: BlitzRun, now: number): number {
  if (run.startedAt === null) return run.seconds * 1000;
  return Math.max(0, run.startedAt + run.seconds * 1000 - now);
}

export function blitzQuestion(run: BlitzRun): Question | undefined {
  return run.over || run.startedAt === null ? undefined : run.deck[run.index];
}

/** True while the result of the last answer is on screen. */
export function showingAnswer(run: BlitzRun, now: number): boolean {
  return !run.over && run.log.length === run.index + 1 && now < run.lockedUntil;
}

/** Record an answer. Returns false, changing nothing, when the run is not accepting one right now. */
export function answerBlitz(run: BlitzRun, choice: number, now: number): boolean {
  const question = blitzQuestion(run);
  if (!question || timeLeft(run, now) <= 0) return false;
  if (run.log.length > run.index) return false; // this question already has its answer
  const hit = isCorrect(question, choice);
  run.log.push({ question, choice, hit });
  if (hit) run.correct += 1;
  run.lockedUntil = now + (hit ? HIT_PAUSE_MS : MISS_PAUSE_MS);
  return true;
}

/**
 * Advance the run to `now`. Returns what changed so the screen knows what to redraw:
 * 'over' the clock ran out (or the deck did), 'next' a new question is up, 'none' nothing.
 */
export function tickBlitz(run: BlitzRun, now: number): 'over' | 'next' | 'none' {
  if (run.over || run.startedAt === null) return 'none';
  if (timeLeft(run, now) <= 0) {
    run.over = true;
    return 'over';
  }
  if (run.log.length === run.index + 1 && now >= run.lockedUntil) {
    if (run.index + 1 >= run.deck.length) {
      run.over = true;
      return 'over';
    }
    run.index += 1;
    return 'next';
  }
  return 'none';
}
