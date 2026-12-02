import type { App } from '../views/common';

/** What a screen is given to work with. */
export interface Stage {
  app: App;
  /** Put a view on screen. `focus` moves keyboard focus to its heading. */
  show(node: HTMLElement, title: string, focus: boolean): void;
  /** Say something to screen readers without moving focus. */
  announce(text: string): void;
  root: HTMLElement;
  /** The current UTC day when the screen was opened. */
  today: string;
}

/** A screen that is on stage. The app forwards keys to it and tells it when it leaves. */
export interface Screen {
  /** Return true when the key was used. */
  onKey?(event: KeyboardEvent): boolean;
  /** Stop timers and listeners. */
  dispose?(): void;
}

/** Keys that answer a question: 1 to 3, and up or down for higher or lower. Returns -1 for any other key. */
export function choiceFromKey(event: KeyboardEvent, mechanic: string, choices: number): number {
  let choice = -1;
  if (/^[1-3]$/.test(event.key)) choice = Number(event.key) - 1;
  else if (mechanic === 'line' && event.key === 'ArrowUp') choice = 0;
  else if (mechanic === 'line' && event.key === 'ArrowDown') choice = 1;
  return choice >= 0 && choice < choices ? choice : -1;
}

export function isNextKey(event: KeyboardEvent): boolean {
  return event.key === 'ArrowRight' || event.key === 'n' || event.key === 'N';
}

export function prefersCalm(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** After an answer: bring the reveal into view above the sticky button and put focus on that button. */
export function settleReveal(root: HTMLElement): void {
  root.querySelector<HTMLElement>('[data-next]')?.focus({ preventScroll: true });
  root.querySelector('.reveal')?.scrollIntoView({ block: 'nearest', behavior: prefersCalm() ? 'auto' : 'smooth' });
}
