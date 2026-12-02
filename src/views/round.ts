import { askLine, choiceLabels, contextLine, explainLine, hintLine, revealLines, verdictLine } from '../copy';
import { h, srOnly } from '../dom';
import { QUESTIONS_PER_ROUND, ROUND_NAME } from '../shared/catalog';
import { formatDayCompact } from '../shared/dates';
import { correctChoice, distances, isCorrect } from '../shared/evaluate';
import { formatNumber } from '../shared/format';
import type { DayManifest, Question } from '../shared/types';
import { currentQuestion, results, type Attempt } from '../state';
import { tape } from '../tape';
import { keyboardHint, lineupLink } from './common';

export interface RoundHandlers {
  choose(choice: number): void;
  next(): void;
}

/** Typographic apostrophes for names such as Ja'Marr and O'Reilly. Display only. */
export function showName(name: string): string {
  return name.replace(/'/g, '’');
}

function progress(attempt: Attempt): HTMLElement {
  const done = results(attempt);
  const items = Array.from({ length: QUESTIONS_PER_ROUND }, (_, i) => {
    const hit = done[i];
    const current = i === attempt.index;
    const state = hit === undefined ? (current ? 'now' : 'todo') : hit ? 'hit' : 'miss';
    const symbol = hit === undefined ? String(i + 1) : hit ? '✓' : '✗';
    const text = hit === undefined ? (current ? 'current question' : 'not answered yet') : hit ? 'correct' : 'missed';
    return h(
      'li',
      { class: `progress__step progress__step--${state}`, ...(current ? { 'aria-current': 'step' } : {}) },
      h('span', { 'aria-hidden': 'true' }, symbol),
      srOnly(`Question ${i + 1}: ${text}`),
    );
  });
  return h(
    'div',
    { class: 'progress' },
    h('ol', { class: 'progress__steps' }, ...items),
    h('p', { class: 'progress__text' }, `Question ${attempt.index + 1} of ${QUESTIONS_PER_ROUND}`),
  );
}

function choiceButton(
  question: Question,
  index: number,
  label: string,
  attempt: Attempt,
  handlers: RoundHandlers,
): HTMLButtonElement {
  const revealed = attempt.revealed;
  const picked = revealed && attempt.answers[attempt.index] === index;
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
    detail = h('span', { class: 'choice__value' }, formatNumber(subject.value));
  } else if (revealed && question.mechanic === 'closest') {
    const off = distances(question.subject.value, question.options)[index] as number;
    detail = h('span', { class: 'choice__off' }, off === 0 ? 'exact' : `off by ${formatNumber(off)}`);
  }

  // Symbol plus words; the longer wording is for screen readers.
  const tagged = (symbol: string, seen: string, spoken: string): HTMLElement =>
    h('span', { class: 'choice__tag' }, h('span', { 'aria-hidden': 'true' }, `${symbol} ${seen}`), srOnly(spoken));
  let tag: HTMLElement | null = null;
  if (picked && correct) tag = tagged('✓', 'Your pick', 'Your pick, correct');
  else if (picked) tag = tagged('✗', 'Your pick', 'Your pick, not correct');
  else if (correct) tag = tagged('✓', 'Answer', 'The correct answer');

  const icon =
    question.mechanic === 'line' ? h('span', { class: 'choice__arrow', 'aria-hidden': 'true' }, index === 0 ? '▲' : '▼') : null;

  return h(
    'button',
    {
      class: classes.join(' '),
      type: 'button',
      'data-choice': index,
      // Answered questions keep their buttons readable but inert.
      ...(revealed ? { disabled: true } : {}),
      onclick: () => handlers.choose(index),
    },
    h('span', { class: 'choice__main' }, icon, h('span', { class: 'choice__label' }, showName(label)), detail),
    tag,
  );
}

function reveal(question: Question, attempt: Attempt, manifest: DayManifest): HTMLElement {
  const choice = attempt.answers[attempt.index] as number;
  const hit = isCorrect(question, choice);
  const source = manifest.sources[question.source];
  return h(
    'div',
    { class: `reveal reveal--${hit ? 'hit' : 'miss'}` },
    h(
      'p',
      { class: 'verdict' },
      h('span', { class: 'verdict__mark', 'aria-hidden': 'true' }, hit ? '✓' : '✗'),
      h('span', { class: 'verdict__text' }, verdictLine(hit)),
    ),
    ...revealLines(question, choice).map((line) => h('p', { class: 'reveal__line' }, showName(line))),
    tape(question, choice),
    source
      ? h(
          'p',
          { class: 'reveal__source' },
          'Source: ',
          h(
            'a',
            { href: source.url, target: '_blank', rel: 'noopener noreferrer' },
            source.name,
            srOnly(' (opens in a new tab)'),
          ),
          `, ${source.license}`,
        )
      : null,
  );
}

export function roundView(attempt: Attempt, manifest: DayManifest, today: string, handlers: RoundHandlers): HTMLElement {
  const question = currentQuestion(attempt) as Question;
  const last = attempt.index === attempt.questions.length - 1;
  const hint = hintLine(question);
  const explain = explainLine(question);
  const subject = question.mechanic === 'more' ? null : question.subject;

  const sheet = h(
    'article',
    { class: `sheet sheet--${question.mechanic}`, 'data-surface': question.league },
    h('p', { class: 'sheet__context' }, contextLine(question)),
    subject ? h('p', { class: 'sheet__subject' }, showName(subject.name)) : null,
    h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, askLine(question)),
    hint && !attempt.revealed ? h('p', { class: 'sheet__hint' }, hint) : null,
    h(
      'div',
      { class: `choices choices--${question.mechanic}`, role: 'group', 'aria-label': 'Your choices' },
      ...choiceLabels(question).map((label, i) => choiceButton(question, i, label, attempt, handlers)),
    ),
    explain && !attempt.revealed ? h('p', { class: 'sheet__explain' }, explain) : null,
    attempt.revealed
      ? null
      : keyboardHint(question.mechanic === 'closest' ? 'Keyboard: press 1, 2 or 3.' : 'Keyboard: press 1 or 2.'),
    attempt.revealed ? reveal(question, attempt, manifest) : null,
  );

  return h(
    'section',
    { class: 'round', 'data-day': attempt.day, 'data-round': attempt.round, 'data-question': attempt.index + 1 },
    h(
      'header',
      { class: 'bar' },
      lineupLink(attempt.day, today, 'Lineup', 'back'),
      h('p', { class: 'bar__where' }, `${ROUND_NAME[attempt.round]}, ${formatDayCompact(attempt.day)}`),
    ),
    progress(attempt),
    sheet,
    attempt.revealed
      ? h(
          'div',
          { class: 'actions' },
          h(
            'button',
            { class: 'button button--primary', type: 'button', 'data-next': true, onclick: () => handlers.next() },
            last ? 'See your score' : 'Next question',
          ),
        )
      : null,
  );
}

/** What a screen reader hears right after answering. */
export function announcement(question: Question, choice: number): string {
  return [verdictLine(isCorrect(question, choice)) + '.', ...revealLines(question, choice)].map(showName).join(' ');
}
