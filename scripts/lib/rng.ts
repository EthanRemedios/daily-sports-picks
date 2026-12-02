/**
 * Small deterministic random helpers. The same seed string always produces the
 * same sequence on every machine, which is what makes a preview identical to
 * the batch that is later published.
 */

/** FNV-1a 32-bit hash of a string. */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: tiny, fast, good enough for shuffles and weighted picks. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngFor(...parts: Array<string | number>): () => number {
  return mulberry32(hash32(parts.join('|')));
}

/** A single reproducible number in [0, 1) for a label. Independent of call order. */
export function unitFor(...parts: Array<string | number>): number {
  return rngFor(...parts)();
}

export function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Pick one item with probability proportional to its weight. Returns -1 for an empty or all-zero list. */
export function weightedIndex(weights: readonly number[], rng: () => number): number {
  let total = 0;
  for (const weight of weights) total += weight > 0 ? weight : 0;
  if (!(total > 0)) return -1;
  let cursor = rng() * total;
  for (let i = 0; i < weights.length; i += 1) {
    const weight = weights[i] as number;
    if (!(weight > 0)) continue;
    cursor -= weight;
    if (cursor < 0) return i;
  }
  // Floating point left a sliver: return the last positive weight.
  for (let i = weights.length - 1; i >= 0; i -= 1) if ((weights[i] as number) > 0) return i;
  return -1;
}
