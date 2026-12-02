import { h } from './dom';
import { formatNumber } from './shared/format';

/**
 * Small pixel effects that answer what the player just did. All of them are
 * skipped when the device asks for reduced motion, and none of them carries
 * information: whatever moves is also written on the screen.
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

/** Confetti falling the height of the screen, for the results worth it. */
export function shower(pieces = 36): void {
  if (calm()) return;
  const layer = h('div', { class: 'fx-layer', 'aria-hidden': 'true' });
  for (let i = 0; i < pieces; i += 1) {
    const piece = h('span', { class: 'fx-fall' });
    piece.style.setProperty('--bit', CONFETTI[i % CONFETTI.length] as string);
    piece.style.setProperty('--drift', `${Math.round((Math.random() - 0.5) * 120)}px`);
    piece.style.setProperty('--wait', `${Math.round(Math.random() * 600)}ms`);
    piece.style.left = `${(((i + Math.random()) / pieces) * 100).toFixed(1)}%`;
    layer.append(piece);
  }
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 2400);
}

/** Replay a one-shot animation class on an element. */
export function replay(element: Element | null, className: string): void {
  if (!element || calm()) return;
  element.classList.remove(className);
  // Reading a layout property restarts the animation when the class comes back.
  void (element as HTMLElement).offsetWidth;
  element.classList.add(className);
}

/**
 * A number that counts up to its value when it arrives on screen. The text in
 * the page is the final number from the start and never changes, so nothing
 * around it moves and anything reading the page reads the real total; the
 * count is drawn over it (see .count in the stylesheet) for about half a second.
 */
export function counted(value: number, from = 0): HTMLElement {
  return h('span', { class: 'count', 'data-count': value, 'data-from': from }, h('span', { class: 'count__text' }, formatNumber(value)));
}

const COUNT_MS = 550;

/** Start every counter inside a freshly shown view. */
export function runCounts(root: ParentNode): void {
  if (calm() || typeof window.requestAnimationFrame !== 'function') return;
  for (const element of root.querySelectorAll<HTMLElement>('[data-count]')) {
    const to = Number(element.dataset.count);
    const from = Number(element.dataset.from ?? 0);
    if (!Number.isFinite(to) || !Number.isFinite(from) || to === from) continue;
    let start = 0;
    element.dataset.live = formatNumber(from);
    const step = (now: number): void => {
      if (!element.isConnected) return;
      if (start === 0) start = now;
      const share = Math.min(1, (now - start) / COUNT_MS);
      // Fast at first, settling at the end.
      const eased = 1 - (1 - share) ** 3;
      if (share < 1) {
        element.dataset.live = formatNumber(Math.round(from + (to - from) * eased));
        window.requestAnimationFrame(step);
      } else {
        // Done: the real text shows again.
        delete element.dataset.live;
      }
    };
    window.requestAnimationFrame(step);
  }
}

/** Lists whose items arrive one after another. Each item is told its place; the stylesheet does the rest. */
const STAGGERED = '.tiles, .modes, .squares, .tier__stars, .daybar__pips, .recap, .ledger, .strip, .days, .packs, .sets, .guesses, .scores';

export function stagger(root: ParentNode): void {
  if (calm()) return;
  for (const list of root.querySelectorAll<HTMLElement>(STAGGERED)) {
    Array.from(list.children).forEach((child, i) => {
      // Set through the CSSOM so a strict style policy allows it.
      (child as HTMLElement).style.setProperty('--i', String(i));
    });
  }
}

/** Make a fuss in proportion to the result that just went up. */
export function celebrate(root: ParentNode): void {
  const tier = root.querySelector<HTMLElement>('.tier')?.dataset.tier;
  if (tier === 'Hall of Famer') shower(44);
  else if (tier === 'MVP') shower(20);
}
