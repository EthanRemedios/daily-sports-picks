import type { Question } from './types';

/**
 * Scoring lives here and nowhere else. The generator, the validator and the
 * browser all call these functions, and every answer is computed from the
 * numbers in the question. No file stores "the answer".
 *
 * Choice order per mechanic:
 *   more     0 = a, 1 = b
 *   line     0 = higher, 1 = lower
 *   closest  0, 1, 2 = the three options in ascending order
 */

export const LINE_CHOICES = ['higher', 'lower'] as const;

export function choiceCount(question: Question): number {
  return question.mechanic === 'closest' ? 3 : 2;
}

/** Distances from the real total to each option of a closest-guess question. */
export function distances(value: number, options: readonly number[]): number[] {
  return options.map((option) => Math.abs(option - value));
}

/**
 * Index of the correct choice. Call problemsWith() first if the question has
 * not been validated: an unfair question (a tie) has no correct choice.
 */
export function correctChoice(question: Question): number {
  switch (question.mechanic) {
    case 'more':
      return question.a.value > question.b.value ? 0 : 1;
    case 'line':
      return question.subject.value > question.benchmark ? 0 : 1;
    case 'closest': {
      const d = distances(question.subject.value, question.options);
      return d.indexOf(Math.min(...d));
    }
  }
}

export function isCorrect(question: Question, choice: number): boolean {
  return choice === correctChoice(question);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Everything that would make a question unfair or unanswerable.
 * An empty list means exactly one choice is correct.
 */
export function problemsWith(question: Question): string[] {
  const problems: string[] = [];
  switch (question.mechanic) {
    case 'more': {
      const { a, b } = question;
      if (!isCount(a.value) || !isCount(b.value)) problems.push('a total is not a finite number');
      if (a.id === b.id) problems.push('both sides are the same player');
      if (a.value === b.value) problems.push(`totals are equal (${a.value})`);
      break;
    }
    case 'line': {
      const { subject, benchmark } = question;
      if (!isCount(subject.value) || !isCount(benchmark)) problems.push('a number is not finite');
      if (subject.value === benchmark) problems.push(`benchmark equals the total (${benchmark})`);
      if (!(benchmark > 0)) problems.push(`benchmark is not positive (${benchmark})`);
      break;
    }
    case 'closest': {
      const { subject, options } = question;
      if (!Array.isArray(options) || options.length !== 3) {
        problems.push('needs exactly three options');
        break;
      }
      if (!isCount(subject.value) || !options.every(isCount)) problems.push('a number is not finite');
      if (new Set(options).size !== 3) problems.push(`options are not distinct (${options.join(', ')})`);
      if (!(options[0] < options[1] && options[1] < options[2])) problems.push('options are not ascending');
      if (!options.every((option) => option > 0)) problems.push('an option is not positive');
      const sorted = [...distances(subject.value, options)].sort((x, y) => x - y);
      if (sorted[0] === sorted[1]) problems.push(`two options are equally close (off by ${sorted[0]})`);
      break;
    }
  }
  return problems;
}
