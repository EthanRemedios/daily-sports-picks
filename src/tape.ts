import { h, s } from './dom';
import { mark } from './sprites';
import { formatNumber } from './shared/format';
import type { Question } from './shared/types';

/**
 * The reveal graphic. A stretch of measuring tape, drawn to scale: what the
 * question put in front of you (benchmark, options) hangs below the tape, the
 * real totals sit above it. Decorative for assistive tech; the sentence next
 * to it states the same numbers.
 */

export interface TapeMark {
  value: number;
  label: string;
  side: 'above' | 'below';
  /** 'real' = a true total, 'pick' = the option the player chose, 'given' = anything else from the question. */
  kind: 'real' | 'pick' | 'given';
  /** Second line under the label. */
  note?: string;
}

export interface TapeSpec {
  from: number;
  to: number;
  marks: TapeMark[];
}

/** 1, 2 or 5 times a power of ten, at least `raw`. */
function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const unit = raw / power;
  const nice = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10;
  return Math.max(1, nice * power);
}

export function tapeSpec(question: Question, choice: number): TapeSpec {
  switch (question.mechanic) {
    case 'more': {
      const { a, b } = question;
      const high = Math.max(a.value, b.value);
      const low = Math.min(a.value, b.value);
      const mid = (high + low) / 2;
      // A fixed share of the totals, so a narrow gap looks narrow and a wide one wide.
      const half = Math.max(high * 0.2, (high - low) * 0.9);
      return {
        from: mid - half,
        to: mid + half,
        marks: [
          { value: a.value, label: `${a.name} ${formatNumber(a.value)}`, side: 'above', kind: 'real' },
          { value: b.value, label: `${b.name} ${formatNumber(b.value)}`, side: 'below', kind: 'real' },
        ],
      };
    }
    case 'line': {
      const { subject, benchmark } = question;
      const high = Math.max(subject.value, benchmark);
      const low = Math.min(subject.value, benchmark);
      const mid = (high + low) / 2;
      const half = Math.max(high * 0.2, (high - low) * 0.9);
      return {
        from: mid - half,
        to: mid + half,
        marks: [
          { value: subject.value, label: `Real total ${formatNumber(subject.value)}`, side: 'above', kind: 'real' },
          { value: benchmark, label: `Benchmark ${formatNumber(benchmark)}`, side: 'below', kind: 'given' },
        ],
      };
    }
    case 'closest': {
      const { subject, options } = question;
      const gap = options[1] - options[0];
      return {
        from: options[0] - gap * 0.5,
        to: options[2] + gap * 0.5,
        marks: [
          { value: subject.value, label: `Real total ${formatNumber(subject.value)}`, side: 'above', kind: 'real' },
          ...options.map(
            (option, i): TapeMark => ({
              value: option,
              label: formatNumber(option),
              side: 'below',
              kind: i === choice ? 'pick' : 'given',
              ...(i === choice ? { note: 'your pick' } : {}),
            }),
          ),
        ],
      };
    }
  }
}

function position(spec: TapeSpec, value: number): number {
  const share = ((value - spec.from) / (spec.to - spec.from)) * 100;
  return Math.min(98, Math.max(2, share));
}

function strip(spec: TapeSpec): SVGElement {
  const width = spec.to - spec.from;
  const step = niceStep(width / 30);
  const lines: SVGElement[] = [];
  const first = Math.ceil(spec.from / step) * step;
  for (let value = first, guard = 0; value <= spec.to && guard < 80; value += step, guard += 1) {
    const x = ((value - spec.from) / width) * 1000;
    const major = Math.round(value / step) % 5 === 0;
    lines.push(
      s('line', {
        class: 'tape-tick',
        x1: x,
        x2: x,
        y1: 0,
        y2: major ? 16 : 9,
        'vector-effect': 'non-scaling-stroke',
      }),
    );
  }
  return s('svg', { class: 'tape__strip', viewBox: '0 0 1000 24', preserveAspectRatio: 'none', focusable: 'false' }, ...lines);
}

function tapeMark(spec: TapeSpec, entry: TapeMark): HTMLElement {
  const element = h(
    'div',
    { class: `tape__mark tape__mark--${entry.side} tape__mark--${entry.kind}` },
    h('span', { class: 'tape__pointer' }, mark(entry.side === 'above' ? 'down' : 'up', 2)),
    h('span', { class: 'tape__label' }, entry.label, entry.note ? h('span', { class: 'tape__note' }, entry.note) : null),
  );
  // Set through the CSSOM (not a style attribute) so a strict style-src policy allows it.
  element.style.setProperty('--x', `${position(spec, entry.value).toFixed(2)}%`);
  return element;
}

/**
 * Pointers sit exactly on their value. Labels are centered on their pointer,
 * then nudged sideways just enough to stay on the tape, whatever the screen
 * width or the length of a name.
 */
export function fitLabels(root: HTMLElement): void {
  for (const row of root.querySelectorAll<HTMLElement>('.tape__row')) {
    const rowWidth = row.clientWidth;
    if (rowWidth === 0) continue;
    for (const entry of row.querySelectorAll<HTMLElement>('.tape__mark')) {
      const label = entry.querySelector<HTMLElement>('.tape__label');
      if (!label) continue;
      // Read the resting position, not offsetLeft: the mark may still be sliding into place.
      const center = (Number.parseFloat(entry.style.getPropertyValue('--x')) / 100) * rowWidth;
      if (!Number.isFinite(center)) continue;
      const width = label.offsetWidth;
      const wanted = center - width / 2;
      const allowed = Math.min(Math.max(wanted, 0), Math.max(0, rowWidth - width));
      label.style.setProperty('--shift', `${(allowed - wanted).toFixed(1)}px`);
    }
  }
}

export function tape(question: Question, choice: number): HTMLElement {
  const spec = tapeSpec(question, choice);
  const above = spec.marks.filter((entry) => entry.side === 'above');
  const below = spec.marks.filter((entry) => entry.side === 'below');
  const root = h(
    'div',
    { class: `tape tape--${question.mechanic}`, 'aria-hidden': 'true' },
    h('div', { class: 'tape__row tape__row--above' }, ...above.map((entry) => tapeMark(spec, entry))),
    strip(spec),
    h('div', { class: 'tape__row tape__row--below' }, ...below.map((entry) => tapeMark(spec, entry))),
  );
  // Runs once the tape is on the page and again whenever its width changes.
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => fitLabels(root)).observe(root);
  return root;
}
