import { choiceCount, isCorrect } from '../shared/evaluate';
import type { Question } from '../shared/types';
import { ADVANCE_GUARD_MS } from '../state';

/**
 * Sudden Death: answer until the first miss. The score is the number of
 * correct answers before it.
 */
export interface StreakRun {
  day: string;
  /** False for the day's shared deck, true for a reshuffled practice run. */
  practice: boolean;
  deck: readonly Question[];
  /** Index of the question on screen. */
  index: number;
  streak: number;
  /** True while the answer to the current question is being shown. */
  revealed: boolean;
  choice: number | null;
  /** True once the run has ended (a miss, or the deck ran out) and its last reveal has been passed. */
  over: boolean;
  missed: boolean;
  answeredAt: number;
  /** Every choice made so far, in order. This is what is saved between visits. */
  answers: number[];
}

export function newStreak(day: string, deck: readonly Question[], practice: boolean): StreakRun {
  return { day, practice, deck, index: 0, streak: 0, revealed: false, choice: null, over: deck.length === 0, missed: false, answeredAt: 0, answers: [] };
}

export function streakQuestion(run: StreakRun): Question | undefined {
  return run.over ? undefined : run.deck[run.index];
}

/** Record an answer. Returns false, changing nothing, if the question already has one. */
export function answerStreak(run: StreakRun, choice: number, now: number): boolean {
  const question = streakQuestion(run);
  if (!question || run.revealed) return false;
  run.choice = choice;
  run.revealed = true;
  run.answeredAt = now;
  run.answers.push(choice);
  if (isCorrect(question, choice)) run.streak += 1;
  else run.missed = true;
  return true;
}

/** Leave the reveal. Returns false if there is nothing to leave or it is too soon after the answer. */
export function advanceStreak(run: StreakRun, now: number): boolean {
  if (run.over || !run.revealed) return false;
  if (now - run.answeredAt < ADVANCE_GUARD_MS) return false;
  run.revealed = false;
  run.choice = null;
  if (run.missed || run.index + 1 >= run.deck.length) run.over = true;
  else run.index += 1;
  return true;
}

/**
 * Carry a run on from the answers given on an earlier visit. Each is played
 * through the same rules, so a run that had ended is ended again; anything
 * that does not fit the deck stops the replay there.
 */
export function resumeStreak(run: StreakRun, answers: readonly number[]): void {
  for (const choice of answers) {
    const question = streakQuestion(run);
    if (!question || !Number.isInteger(choice) || choice < 0 || choice >= choiceCount(question)) return;
    answerStreak(run, choice, 0);
    advanceStreak(run, ADVANCE_GUARD_MS);
  }
}

/** True when every question in the deck was answered correctly. */
export function clearedDeck(run: StreakRun): boolean {
  return run.over && !run.missed && run.deck.length > 0;
}
