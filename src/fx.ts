import { h } from './dom';

/**
 * Small pixel effects that answer what the player just did. All of them are
 * skipped when the device asks for reduced motion.
 */

function calm(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const CONFETTI = ['#ffcf3f', '#3fdc7d', '#3fd6ff', '#ff5fa8', '#ffffff', '#ff8a3c'];

/** A burst of square confetti from the middle of an element. */
export function burst(from: Element, pieces = 14): void {
  if (calm()) return;
  const box = from.getBoundingClientRect();
  const layer = h('div', { class: 'fx-layer', 'aria-hidden': 'true' });
  for (let i = 0; i < pieces; i += 1) {
    const piece = h('span', { class: 'fx-bit' });
    const angle = (i / pieces) * Math.PI * 2 + Math.random() * 0.6;
    const reach = 44 + Math.random() * 56;
    // Set through the CSSOM so a strict style policy allows it.
    piece.style.setProperty('--dx', `${Math.round(Math.cos(angle) * reach)}px`);
    piece.style.setProperty('--dy', `${Math.round(Math.sin(angle) * reach - 28)}px`);
    piece.style.setProperty('--bit', CONFETTI[i % CONFETTI.length] as string);
    piece.style.left = `${Math.round(box.left + box.width / 2)}px`;
    piece.style.top = `${Math.round(box.top + box.height / 2)}px`;
    layer.append(piece);
  }
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 900);
}

/** Replay a one-shot animation class on an element. */
export function replay(element: Element | null, className: string): void {
  if (!element || calm()) return;
  element.classList.remove(className);
  // Reading a layout property restarts the animation when the class comes back.
  void (element as HTMLElement).offsetWidth;
  element.classList.add(className);
}
