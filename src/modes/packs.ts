import { PACKS, PACK_SETS, PACK_SET_SIZE, type Pack } from '../shared/packs';
import { store } from '../store';

/**
 * What is remembered about packs. A pack's sets depend on the version of the
 * question pool they are drawn from, so everything is kept per version: when
 * a new pool is published, its packs start fresh.
 */

/** The key a pack's played sets are kept under. */
export function packKey(poolId: string, packId: string): string {
  return `${poolId}/${packId}`;
}

/** The id the best score for one set is kept under. `set` counts from 0. */
export function setRecord(poolId: string, packId: string, set: number): string {
  return `pack:${poolId}/${packId}:${set}`;
}

export interface PackProgress {
  /** One entry per set: the best score, or null when the set has not been played. */
  best: Array<number | null>;
  played: number;
  perfect: number;
}

export function packProgress(poolId: string, pack: Pack): PackProgress {
  const done = new Set(store.packSets(packKey(poolId, pack.id)));
  const best = Array.from({ length: PACK_SETS }, (_, set) => (done.has(set) ? (store.totals(setRecord(poolId, pack.id, set))?.best ?? 0) : null));
  return { best, played: best.filter((score) => score !== null).length, perfect: best.filter((score) => score === PACK_SET_SIZE).length };
}

/** Every pack together: sets played, and how many there are. */
export function allPacksProgress(poolId: string): { played: number; perfect: number; total: number } {
  const each = PACKS.map((pack) => packProgress(poolId, pack));
  return { played: each.reduce((sum, own) => sum + own.played, 0), perfect: each.reduce((sum, own) => sum + own.perfect, 0), total: PACKS.length * PACK_SETS };
}

/** Record a finished set. Returns true when the score beat an earlier one for that set. */
export function finishSet(poolId: string, pack: Pack, set: number, score: number): boolean {
  const key = packKey(poolId, pack.id);
  const before = store.packSets(key).includes(set);
  const earlier = store.totals(setRecord(poolId, pack.id, set))?.best ?? 0;
  store.markPackSet(key, set);
  store.best(setRecord(poolId, pack.id, set), score);
  return before && score > earlier;
}

/** The first set not played yet, looking forward from `after` and wrapping round. Null when every set has been played. */
export function nextSet(poolId: string, pack: Pack, after: number): number | null {
  const done = new Set(store.packSets(packKey(poolId, pack.id)));
  for (let step = 1; step <= PACK_SETS; step += 1) {
    const set = (after + step) % PACK_SETS;
    if (!done.has(set)) return set;
  }
  return null;
}
