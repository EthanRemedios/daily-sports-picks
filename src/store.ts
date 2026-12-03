import { addDays, isDay } from './shared/dates';

/**
 * What the game remembers on this device: answers already given, results,
 * and the streak. It is one entry in the browser's local storage. Nothing in
 * it identifies anyone and none of it is ever sent anywhere.
 *
 * If storage is blocked (a private window, some embedded previews) the game
 * still works: everything is kept in memory for the visit instead.
 */

export const STORE_KEY = 'dsp.v1';
/** Day-by-day detail is kept this long. Totals and the best streak are kept for good. */
export const KEEP_DAYS = 120;

export interface Finish {
  score: number;
  max: number;
  /** UTC day it was finished. */
  on: string;
}

export interface DayRecord {
  /** Unfinished or finished state of each game that day, in whatever shape the game keeps. */
  state?: Record<string, unknown>;
  /** Games finished, by id: "round:nhl", "cuts", "streak" and so on. */
  done?: Record<string, Finish>;
}

export interface Totals {
  played: number;
  score: number;
  max: number;
  best: number;
  /** Times the top score was reached. */
  perfect: number;
  /** Times the score was above zero: a solve, a safe finish. */
  wins: number;
}

export interface Saved {
  v: 1;
  days: Record<string, DayRecord>;
  totals: Record<string, Totals>;
  /** UTC days on which a daily game was finished on its own date, ascending. */
  active: string[];
  bestStreak: number;
  /** Themed packs: which sets of a pack have been played. */
  packs: Record<string, number[]>;
  /** The pick (league and seasons) each daily game was last played with, as "nhl-5". */
  picks: Record<string, string>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function blank(): Saved {
  return { v: 1, days: {}, totals: {}, active: [], bestStreak: 0, packs: {}, picks: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read whatever is stored, keeping only what has the right shape. Anything unreadable starts fresh. */
export function parseSaved(text: string | null): Saved {
  if (!text) return blank();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return blank();
  }
  if (!isRecord(raw) || raw.v !== 1) return blank();
  const out = blank();
  if (isRecord(raw.days)) {
    for (const [day, entry] of Object.entries(raw.days)) {
      if (!isDay(day) || !isRecord(entry)) continue;
      const record: DayRecord = {};
      if (isRecord(entry.state)) record.state = entry.state;
      if (isRecord(entry.done)) {
        record.done = {};
        for (const [id, finish] of Object.entries(entry.done)) {
          if (isRecord(finish) && Number.isFinite(finish.score) && Number.isFinite(finish.max) && isDay(finish.on)) {
            record.done[id] = { score: finish.score as number, max: finish.max as number, on: finish.on };
          }
        }
      }
      out.days[day] = record;
    }
  }
  if (isRecord(raw.totals)) {
    for (const [id, totals] of Object.entries(raw.totals)) {
      if (!isRecord(totals)) continue;
      const number = (value: unknown): number => (Number.isFinite(value) ? (value as number) : 0);
      out.totals[id] = { played: number(totals.played), score: number(totals.score), max: number(totals.max), best: number(totals.best), perfect: number(totals.perfect), wins: number(totals.wins) };
    }
  }
  if (Array.isArray(raw.active)) out.active = [...new Set(raw.active.filter(isDay))].sort();
  if (Number.isFinite(raw.bestStreak)) out.bestStreak = Math.max(0, raw.bestStreak as number);
  if (isRecord(raw.packs)) {
    for (const [id, sets] of Object.entries(raw.packs)) {
      if (Array.isArray(sets)) out.packs[id] = [...new Set(sets.filter((set): set is number => Number.isInteger(set) && set >= 0))].sort((x, y) => x - y);
    }
  }
  if (isRecord(raw.picks)) {
    for (const [mode, key] of Object.entries(raw.picks)) if (typeof key === 'string' && /^[a-z0-9-]{1,16}$/.test(key)) out.picks[mode] = key;
  }
  return out;
}

/** The run of consecutive days ending on `end`, counted from a sorted list of days. */
function runEnding(active: readonly string[], end: string): number {
  const days = new Set(active);
  let length = 0;
  for (let day = end; days.has(day); day = addDays(day, -1)) length += 1;
  return length;
}

export interface Streak {
  /** Consecutive days played, ending today or (if today is still open) yesterday. */
  current: number;
  best: number;
  playedToday: boolean;
}

export interface Store {
  /** True when what is saved will still be there after the page is closed. */
  lasting(): boolean;
  state<T>(day: string, id: string): T | null;
  saveState(day: string, id: string, state: unknown): void;
  finished(day: string, id: string): Finish | null;
  /** Everything finished on a day, by id. */
  doneOn(day: string): Record<string, Finish>;
  /** The pick a daily game was last played with ("nhl-5"), or null. */
  pickFor(mode: string): string | null;
  setPick(mode: string, key: string): void;
  /**
   * Record that a game is over. Only the first finish of a game on a day
   * counts; later ones change nothing. `today` is the current UTC day.
   * Returns true when this was the first.
   */
  finish(day: string, id: string, score: number, max: number, today: string): boolean;
  /** Record an arcade best without marking a day as played. Returns true when it is a new best. */
  best(id: string, score: number): boolean;
  totals(id: string): Totals | null;
  everyTotal(): Record<string, Totals>;
  streak(today: string): Streak;
  /** What was finished on each of the last `count` days, oldest first. */
  recent(today: string, count: number): Array<{ day: string; done: Record<string, Finish> }>;
  packSets(pack: string): number[];
  markPackSet(pack: string, set: number): void;
  /** True when nothing at all has been saved. */
  empty(): boolean;
  erase(): void;
  /** A copy of everything saved, for tests and for showing what is kept. */
  dump(): Saved;
}

export function createStore(storage: StorageLike | null): Store {
  let lasting = storage !== null;
  let saved = blank();
  if (storage) {
    try {
      saved = parseSaved(storage.getItem(STORE_KEY));
    } catch {
      lasting = false;
    }
  }

  function write(): void {
    if (!storage || !lasting) return;
    try {
      storage.setItem(STORE_KEY, JSON.stringify(saved));
    } catch {
      // Full, or blocked after all: carry on from memory.
      lasting = false;
    }
  }

  function dayOf(day: string): DayRecord {
    let record = saved.days[day];
    if (!record) {
      record = {};
      saved.days[day] = record;
    }
    return record;
  }

  function prune(today: string): void {
    const oldest = addDays(today, -KEEP_DAYS);
    for (const day of Object.keys(saved.days)) if (day < oldest) delete saved.days[day];
  }

  function addTotals(id: string, score: number, max: number): void {
    const totals = saved.totals[id] ?? { played: 0, score: 0, max: 0, best: 0, perfect: 0, wins: 0 };
    totals.played += 1;
    totals.score += score;
    totals.max += max;
    totals.best = Math.max(totals.best, score);
    if (max > 0 && score >= max) totals.perfect += 1;
    if (score > 0) totals.wins += 1;
    saved.totals[id] = totals;
  }

  return {
    lasting: () => lasting,
    state<T>(day: string, id: string): T | null {
      const value = saved.days[day]?.state?.[id];
      return value === undefined ? null : (value as T);
    },
    saveState(day, id, state) {
      const record = dayOf(day);
      record.state = { ...(record.state ?? {}), [id]: state };
      write();
    },
    finished(day, id) {
      return saved.days[day]?.done?.[id] ?? null;
    },
    doneOn: (day) => ({ ...(saved.days[day]?.done ?? {}) }),
    pickFor: (mode) => saved.picks[mode] ?? null,
    setPick(mode, key) {
      if (saved.picks[mode] === key) return;
      saved.picks = { ...saved.picks, [mode]: key };
      write();
    },
    finish(day, id, score, max, today) {
      const record = dayOf(day);
      if (record.done?.[id]) return false;
      record.done = { ...(record.done ?? {}), [id]: { score, max, on: today } };
      addTotals(id, score, max);
      if (day === today && !saved.active.includes(today)) {
        saved.active = [...saved.active, today].sort();
        saved.bestStreak = Math.max(saved.bestStreak, runEnding(saved.active, today));
      }
      prune(today);
      write();
      return true;
    },
    best(id, score) {
      const totals = saved.totals[id] ?? { played: 0, score: 0, max: 0, best: 0, perfect: 0, wins: 0 };
      const better = score > totals.best;
      totals.best = Math.max(totals.best, score);
      saved.totals[id] = totals;
      write();
      return better;
    },
    // Copies, so nothing outside can change what is saved.
    totals: (id) => (saved.totals[id] ? { ...saved.totals[id] } : null),
    everyTotal: () => Object.fromEntries(Object.entries(saved.totals).map(([id, totals]) => [id, { ...totals }])),
    streak(today) {
      const playedToday = saved.active.includes(today);
      const current = runEnding(saved.active, playedToday ? today : addDays(today, -1));
      return { current, best: Math.max(saved.bestStreak, current), playedToday };
    },
    recent(today, count) {
      return Array.from({ length: count }, (_, i) => {
        const day = addDays(today, i - (count - 1));
        return { day, done: { ...(saved.days[day]?.done ?? {}) } };
      });
    },
    packSets: (pack) => [...(saved.packs[pack] ?? [])],
    markPackSet(pack, set) {
      const sets = new Set(saved.packs[pack] ?? []);
      sets.add(set);
      saved.packs[pack] = [...sets].sort((x, y) => x - y);
      write();
    },
    empty: () => Object.keys(saved.days).length === 0 && Object.keys(saved.totals).length === 0 && Object.keys(saved.packs).length === 0 && Object.keys(saved.picks).length === 0,
    erase() {
      saved = blank();
      if (storage) {
        try {
          storage.removeItem(STORE_KEY);
        } catch {
          lasting = false;
        }
      }
    },
    dump: () => JSON.parse(JSON.stringify(saved)) as Saved,
  };
}

/** The browser's local storage, or null where it is missing or refuses to be touched. */
function browserStorage(): StorageLike | null {
  try {
    const storage = window.localStorage;
    const probe = `${STORE_KEY}.probe`;
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** The one store the site uses. */
export const store: Store = createStore(typeof window === 'undefined' ? null : browserStorage());

/**
 * Games also hold what is on screen in memory (a run in progress, a result
 * just reached). Each registers here how to let go of it, so that erasing
 * really starts from nothing instead of quietly writing an old result back.
 */
const forgetters: Array<() => void> = [];

export function onErase(forget: () => void): void {
  forgetters.push(forget);
}

/** Erase what is saved and everything held in memory about it. */
export function eraseEverything(): void {
  store.erase();
  for (const forget of forgetters) forget();
}
