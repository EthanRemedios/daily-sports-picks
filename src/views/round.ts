import { askLine, choiceLabels, closeCall, contextLine, explainLine, hintLine, kickerLine, revealLines, verdictLine } from '../copy';
import { h, srOnly } from '../dom';
import { counted } from '../fx';
import { QUESTIONS_PER_ROUND, ROUND_NAME } from '../shared/catalog';
import { formatDayCompact } from '../shared/dates';
import { correctChoice, distances, isCorrect } from '../shared/evaluate';
import { formatNumber } from '../shared/format';
import type { DayManifest, Question, SourceRef } from '../shared/types';
import { flicker, icon, mark } from '../sprites';
import { currentQuestion, results, type Attempt } from '../state';
import { tape } from '../tape';
import { keyboardHint, lineupLink, sourceLine, topBar } from './common';

export interface RoundHandlers {
  choose(choice: number): void;
  next(): void;
}

/** Typographic apostrophes for names such as Ja'Marr and O'Reilly. Display only. */
export function showName(name: string): string {
  return name.replace(/'/g, '’');
}

/** How many of the latest answers in a row were right. */
export function hitRun(hits: readonly boolean[]): number {
  let run = 0;
  for (let i = hits.length - 1; i >= 0 && hits[i]; i -= 1) run += 1;
  return run;
}

/**
 * The row of boxes above a question: one per question, marked as they are
 * answered. `done` is the result of each answered question, `index` the one on screen.
 */
export function progressBar(done: readonly boolean[], index: number, total: number = QUESTIONS_PER_ROUND): HTMLElement {
  const items = Array.from({ length: total }, (_, i) => {
    const hit = done[i];
    const current = i === index;
    const state = hit === undefined ? (current ? 'now' : 'todo') : hit ? 'hit' : 'miss';
    const text = hit === undefined ? (current ? 'current question' : 'not answered yet') : hit ? 'correct' : 'missed';
    return h(
      'li',
      // The box for the answer just given is the newest mark on the row.
      { class: `progress__step progress__step--${state}${hit !== undefined && i === done.length - 1 && current ? ' is-new' : ''}`, ...(current ? { 'aria-current': 'step' } : {}) },
      hit === undefined ? h('span', { 'aria-hidden': 'true' }, String(i + 1)) : mark(hit ? 'check' : 'cross', 2),
      srOnly(`Question ${i + 1}: ${text}`),
    );
  });
  return h(
    'div',
    { class: 'progress' },
    h('ol', { class: 'progress__steps' }, ...items),
    // "Question" is for screen readers; five boxes leave room for only the count on a small phone.
    h('p', { class: 'progress__text' }, srOnly('Question '), `${Math.min(index + 1, total)} of ${total}`),
  );
}

/** What the sheet needs to know about the question on screen. */
export interface SheetState {
  /** True once the question has been answered. */
  revealed: boolean;
  /** The choice that was picked, when revealed. */
  choice: number | null;
}

export interface SheetOptions {
  /** Blitz: show right and wrong on the choices, skip the written reveal and the tape. */
  compact?: boolean;
  /** Put the question in an h2 instead of the h1 (when the screen has its own h1). */
  heading?: 'h1' | 'h2';
  /** Right answers in a row, counting this one. Two or more get a mention in the reveal. */
  run?: number;
}

function choiceButton(question: Question, index: number, label: string, state: SheetState, choose: (choice: number) => void): HTMLButtonElement {
  const revealed = state.revealed;
  const picked = revealed && state.choice === index;
  const correct = revealed && correctChoice(question) === index;
  const classes = ['choice', `choice--${question.mechanic}`];
  if (picked) classes.push('is-picked');
  if (correct) classes.push('is-correct');
  if (picked && !correct) classes.push('is-wrong');
  if (revealed && !picked && !correct) classes.push('is-other');

  // After the reveal each choice states its number, so nothing is left to infer from color.
  let detail: HTMLElement | null = null;
  if (revealed && question.mechanic === 'more') {
    const subject = index === 0 ? question.a : question.b;
    detail = h('span', { class: 'choice__value' }, counted(subject.value));
  } else if (revealed && question.mechanic === 'closest') {
    const off = distances(question.subject.value, question.options)[index] as number;
    detail = h('span', { class: 'choice__off' }, off === 0 ? 'exact' : `off by ${formatNumber(off)}`);
  }

  // A drawn symbol plus words; the longer wording is for screen readers.
  const tagged = (symbol: 'check' | 'cross', seen: string, spoken: string): HTMLElement =>
    h('span', { class: `choice__tag choice__tag--${symbol}` }, mark(symbol, 2), h('span', { 'aria-hidden': 'true' }, seen), srOnly(spoken));
  let tag: HTMLElement | null = null;
  if (picked && correct) tag = tagged('check', 'Your pick', 'Your pick, correct');
  else if (picked) tag = tagged('cross', 'Your pick', 'Your pick, not correct');
  else if (correct) tag = tagged('check', 'Answer', 'The correct answer');

  const arrow = question.mechanic === 'line' ? h('span', { class: 'choice__arrow' }, mark(index === 0 ? 'up' : 'down', 2)) : null;

  return h(
    'button',
    {
      class: classes.join(' '),
      type: 'button',
      'data-choice': index,
      // Answered questions keep their buttons readable but inert.
      ...(revealed ? { disabled: true } : {}),
      onclick: () => choose(index),
    },
    h('span', { class: 'choice__main' }, arrow, h('span', { class: 'choice__label' }, showName(label)), detail),
    tag,
  );
}

function revealBlock(question: Question, choice: number, source: SourceRef | undefined, run: number): HTMLElement {
  const hit = isCorrect(question, choice);
  const close = closeCall(question, choice);
  const kicker = kickerLine(question);
  return h(
    'div',
    { class: `reveal reveal--${hit ? 'hit' : 'miss'}` },
    h(
      'p',
      { class: 'verdict' },
      h('span', { class: 'verdict__mark' }, mark(hit ? 'check' : 'cross', 3)),
      h('span', { class: 'verdict__text' }, verdictLine(hit)),
      hit && run >= 2 ? h('span', { class: 'verdict__run', 'data-run': run }, flicker(2), `${run} straight`) : null,
    ),
    close ? h('p', { class: 'reveal__tag', 'data-close': true }, close) : null,
    ...revealLines(question, choice).map((line) => h('p', { class: 'reveal__line' }, showName(line))),
    kicker ? h('p', { class: 'kicker', 'data-kicker': true }, icon('star', { scale: 2 }), h('span', {}, showName(kicker))) : null,
    tape(question, choice),
    sourceLine(source),
  );
}

/**
 * One question on its league's surface: context, question, choices and, once
 * answered, the reveal. Used by the daily rounds, Sudden Death and Blitz.
 */
export function questionSheet(
  question: Question,
  state: SheetState,
  sources: Record<string, SourceRef>,
  choose: (choice: number) => void,
  options: SheetOptions = {},
): HTMLElement {
  const hint = hintLine(question);
  const explain = explainLine(question);
  const subject = question.mechanic === 'more' ? null : question.subject;
  const quiet = state.revealed || options.compact;
  return h(
    'article',
    { class: `sheet sheet--${question.mechanic}${options.compact ? ' sheet--compact' : ''}`, 'data-surface': question.league, 'data-qid': question.id },
    h('p', { class: 'sheet__context' }, contextLine(question)),
    subject ? h('p', { class: 'sheet__subject' }, showName(subject.name)) : null,
    h(options.heading ?? 'h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, askLine(question)),
    hint && !quiet ? h('p', { class: 'sheet__hint' }, hint) : null,
    h(
      'div',
      { class: `choices choices--${question.mechanic}`, role: 'group', 'aria-label': 'Your choices' },
      ...choiceLabels(question).map((label, i) => choiceButton(question, i, label, state, choose)),
    ),
    explain && !quiet ? h('p', { class: 'sheet__explain' }, explain) : null,
    quiet ? null : keyboardHint(question.mechanic === 'closest' ? 'Keyboard: press 1, 2 or 3.' : 'Keyboard: press 1 or 2.'),
    state.revealed && !options.compact && state.choice !== null ? revealBlock(question, state.choice, sources[question.source], options.run ?? 0) : null,
  );
}

/** The sticky button that moves on from a reveal. */
export function nextButton(label: string, next: () => void): HTMLElement {
  return h('div', { class: 'actions' }, h('button', { class: 'button button--primary', type: 'button', 'data-next': true, onclick: () => next() }, label));
}

export function roundView(attempt: Attempt, manifest: DayManifest, today: string, handlers: RoundHandlers): HTMLElement {
  const question = currentQuestion(attempt) as Question;
  const last = attempt.index === attempt.questions.length - 1;
  const state: SheetState = { revealed: attempt.revealed, choice: attempt.revealed ? (attempt.answers[attempt.index] as number) : null };
  return h(
    'section',
    { class: 'round', 'data-day': attempt.day, 'data-round': attempt.round, 'data-question': attempt.index + 1 },
    topBar(lineupLink(attempt.day, today, 'Lineup', 'back'), `${ROUND_NAME[attempt.round]}, ${formatDayCompact(attempt.day)}`),
    progressBar(results(attempt), attempt.index),
    questionSheet(question, state, manifest.sources, handlers.choose, { run: attempt.revealed ? hitRun(results(attempt)) : 0 }),
    attempt.revealed ? nextButton(last ? 'See your score' : 'Next question', handlers.next) : null,
  );
}

/** What a screen reader hears right after answering. */
export function announcement(question: Question, choice: number): string {
  const kicker = kickerLine(question);
  return [verdictLine(isCorrect(question, choice)) + '.', ...revealLines(question, choice), ...(kicker ? [kicker] : [])].map(showName).join(' ');
}
