import { factKeysOf } from '../shared/keys';
import { rngFor, shuffled } from '../shared/rng';
import type { Question } from '../shared/types';

/**
 * Sudden Death and Blitz deal from the prebuilt arcade pool. The order for a
 * given date is a seeded shuffle, so everyone gets the same deck that day;
 * a practice run uses a random seed instead.
 */

export interface DeckOptions {
  /** Same seed, same deck. Use deckSeed() for the daily deck. */
  seed: string;
  /** Totals behind that day's daily rounds. Questions that would show one of them are left out. */
  exclude?: ReadonlySet<string>;
  /** Only two-choice questions (Blitz is played at speed). */
  twoChoiceOnly?: boolean;
}

export function deckSeed(poolId: string, mode: string, day: string): string {
  return `${poolId}|${mode}|${day}`;
}

export function randomSeed(): string {
  const words = new Uint32Array(2);
  crypto.getRandomValues(words);
  return `practice|${words[0]}|${words[1]}`;
}

export function buildDeck(pool: readonly Question[], options: DeckOptions): Question[] {
  const exclude = options.exclude ?? new Set<string>();
  const eligible = pool
    .filter((question) => !options.twoChoiceOnly || question.mechanic !== 'closest')
    .filter((question) => !factKeysOf(question).some((key) => exclude.has(key)))
    // Sort first, so the deal depends on the seed and the questions, never on file order.
    .sort((x, y) => x.id.localeCompare(y.id));
  return shuffled(eligible, rngFor(options.seed));
}

/** Every total shown by a set of questions. */
export function factsShown(questions: readonly Question[]): Set<string> {
  return new Set(questions.flatMap(factKeysOf));
}
