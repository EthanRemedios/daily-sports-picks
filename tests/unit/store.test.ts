import { beforeEach, describe, expect, it } from 'vitest';
import { dayCard, dayProgress, record, takeFinish, takeNews } from '../../src/celebrate';
import { addDays } from '../../src/shared/dates';
import { getAttempt, startAttempt } from '../../src/state';
import { KEEP_DAYS, STORE_KEY, createStore, eraseEverything, onErase, parseSaved, store, type StorageLike } from '../../src/store';
import { line } from '../helpers/questions';

/** A stand-in for the browser's local storage. */
function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string>; writes: number } {
  const data = new Map(Object.entries(initial));
  const storage = {
    data,
    writes: 0,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.writes += 1;
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
  return storage;
}

const DAY = '2026-12-02';

describe('what the game keeps on the device', () => {
  it('keeps everything under one key and reads it back on the next visit', () => {
    const storage = fakeStorage();
    const first = createStore(storage);
    first.saveState(DAY, 'cuts', { picks: [3], revealed: true });
    first.finish(DAY, 'rank', 4, 5, DAY);
    expect([...storage.data.keys()]).toEqual([STORE_KEY]);

    const second = createStore(storage);
    expect(second.state(DAY, 'cuts')).toEqual({ picks: [3], revealed: true });
    expect(second.finished(DAY, 'rank')).toEqual({ score: 4, max: 5, on: DAY });
    expect(second.totals('rank')).toEqual({ played: 1, score: 4, max: 5, best: 4, perfect: 0, wins: 1 });
    expect(second.lasting()).toBe(true);
    expect(second.empty()).toBe(false);
  });

  it('counts only the first finish of a game on a day', () => {
    const own = createStore(fakeStorage());
    expect(own.finish(DAY, 'bust', 900, 1000, DAY)).toBe(true);
    expect(own.finish(DAY, 'bust', 1000, 1000, DAY)).toBe(false);
    expect(own.finished(DAY, 'bust')?.score).toBe(900);
    expect(own.totals('bust')).toMatchObject({ played: 1, score: 900, best: 900, perfect: 0 });
  });

  it('adds up totals: played, best, perfect scores and wins', () => {
    const own = createStore(null);
    own.finish('2026-12-01', 'round:nhl', 5, 5, '2026-12-01');
    own.finish('2026-12-02', 'round:nhl', 0, 5, '2026-12-02');
    own.finish('2026-12-03', 'round:nhl', 3, 5, '2026-12-03');
    expect(own.totals('round:nhl')).toEqual({ played: 3, score: 8, max: 15, best: 5, perfect: 1, wins: 2 });
    expect(own.totals('round:nba')).toBeNull();
  });

  it('builds a streak from consecutive days, each counted when a game is finished on its own date', () => {
    const own = createStore(null);
    own.finish('2026-12-01', 'cuts', 10, 300, '2026-12-01');
    own.finish('2026-12-02', 'squads', 4, 4, '2026-12-02');
    expect(own.streak('2026-12-02')).toEqual({ current: 2, best: 2, playedToday: true });
    // The next morning the streak is still alive, waiting for today.
    expect(own.streak('2026-12-03')).toEqual({ current: 2, best: 2, playedToday: false });
    // Miss a day and it is gone, but the best stays.
    expect(own.streak('2026-12-04')).toEqual({ current: 0, best: 2, playedToday: false });
    own.finish('2026-12-04', 'rank', 1, 5, '2026-12-04');
    expect(own.streak('2026-12-04')).toEqual({ current: 1, best: 2, playedToday: true });
  });

  it('does not count an earlier lineup played late towards the streak', () => {
    const own = createStore(null);
    own.finish('2026-12-01', 'cuts', 10, 300, '2026-12-05');
    expect(own.streak('2026-12-05')).toEqual({ current: 0, best: 0, playedToday: false });
    expect(own.finished('2026-12-01', 'cuts')?.on).toBe('2026-12-05');
  });

  it('shows the last few days, oldest first', () => {
    const own = createStore(null);
    own.finish('2026-12-01', 'cuts', 10, 300, '2026-12-01');
    const recent = own.recent('2026-12-03', 3);
    expect(recent.map((entry) => entry.day)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(Object.keys(recent[0]!.done)).toEqual(['cuts']);
    expect(recent[1]!.done).toEqual({});
  });

  it('drops day-by-day detail after about four months but keeps totals and the best streak', () => {
    const own = createStore(null);
    own.finish('2026-01-01', 'cuts', 100, 300, '2026-01-01');
    const later = addDays('2026-01-01', KEEP_DAYS + 5);
    own.finish(later, 'cuts', 50, 300, later);
    expect(own.finished('2026-01-01', 'cuts')).toBeNull();
    expect(own.totals('cuts')).toMatchObject({ played: 2, best: 100 });
    expect(own.streak(later).best).toBe(1);
  });

  it('keeps an arcade best without marking a day as played', () => {
    const own = createStore(null);
    expect(own.best('streak', 7)).toBe(true);
    expect(own.best('streak', 5)).toBe(false);
    expect(own.best('streak', 9)).toBe(true);
    expect(own.totals('streak')).toMatchObject({ played: 0, best: 9 });
    expect(own.streak(DAY).current).toBe(0);
  });

  it('remembers which sets of a pack have been played', () => {
    const own = createStore(fakeStorage());
    own.markPackSet('v1/throwback', 2);
    own.markPackSet('v1/throwback', 0);
    own.markPackSet('v1/throwback', 2);
    expect(own.packSets('v1/throwback')).toEqual([0, 2]);
    expect(own.packSets('v1/snipers')).toEqual([]);
  });

  it('erases everything, from memory and from storage', () => {
    const storage = fakeStorage();
    const own = createStore(storage);
    own.finish(DAY, 'cuts', 10, 300, DAY);
    own.markPackSet('v1/throwback', 0);
    own.erase();
    expect(own.empty()).toBe(true);
    expect(own.streak(DAY)).toEqual({ current: 0, best: 0, playedToday: false });
    expect(storage.data.has(STORE_KEY)).toBe(false);
  });

  it('works from memory when storage is missing or refuses to be written', () => {
    const none = createStore(null);
    none.finish(DAY, 'cuts', 10, 300, DAY);
    expect(none.lasting()).toBe(false);
    expect(none.finished(DAY, 'cuts')?.score).toBe(10);

    const full: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
    };
    const own = createStore(full);
    own.saveState(DAY, 'bust', { moves: ['take'] });
    expect(own.lasting()).toBe(false);
    expect(own.state(DAY, 'bust')).toEqual({ moves: ['take'] });

    const blocked: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(createStore(blocked).lasting()).toBe(false);
  });

  it('starts fresh from anything it cannot read, and keeps only what has the right shape', () => {
    expect(parseSaved(null).days).toEqual({});
    expect(parseSaved('not json').totals).toEqual({});
    expect(parseSaved(JSON.stringify({ v: 2, days: { [DAY]: {} } })).days).toEqual({});
    const mixed = parseSaved(
      JSON.stringify({
        v: 1,
        days: { [DAY]: { done: { cuts: { score: 10, max: 300, on: DAY }, bad: { score: 'x' } }, state: { cuts: 1 } }, 'not-a-day': {} },
        totals: { cuts: { played: 2, score: 'NaN' }, junk: 4 },
        active: [DAY, 'nope', DAY, '2026-12-01'],
        bestStreak: -3,
        packs: { 'v1/throwback': [1, 1, -2, 'x', 0] },
      }),
    );
    expect(Object.keys(mixed.days)).toEqual([DAY]);
    expect(mixed.days[DAY]!.done).toEqual({ cuts: { score: 10, max: 300, on: DAY } });
    expect(mixed.totals).toEqual({ cuts: { played: 2, score: 0, max: 0, best: 0, perfect: 0, wins: 0 } });
    expect(mixed.active).toEqual(['2026-12-01', DAY]);
    expect(mixed.bestStreak).toBe(0);
    expect(mixed.packs).toEqual({ 'v1/throwback': [0, 1] });
  });

  it('hands out copies, so nothing outside can change what is saved', () => {
    const own = createStore(null);
    own.finish(DAY, 'cuts', 10, 300, DAY);
    const dump = own.dump();
    dump.totals.cuts!.best = 999;
    dump.active.push('2030-01-01');
    expect(own.totals('cuts')?.best).toBe(10);
    expect(own.streak(DAY).current).toBe(1);
  });
});

describe('news for a result screen', () => {
  beforeEach(() => {
    store.erase();
    takeFinish();
  });

  it('reports the streak once, for the finish that counted today', () => {
    expect(record(DAY, 'cuts', 60, 300, DAY)).toBe(true);
    expect(takeNews(DAY, 'cuts')).toEqual({ streak: 1, best: false });
    // told once
    expect(takeNews(DAY, 'cuts')).toBeNull();
    // a second game the same day keeps the streak where it is, so there is no streak news
    expect(record(DAY, 'rank', 2, 5, DAY)).toBe(true);
    expect(takeNews(DAY, 'rank')).toBeNull();
    // the next day it grows
    const next = addDays(DAY, 1);
    record(next, 'cuts', 30, 300, next);
    expect(takeNews(next, 'cuts')).toEqual({ streak: 2, best: false });
  });

  it('reports a beaten best, but never the first time a game is played', () => {
    record(DAY, 'cuts', 60, 300, DAY);
    takeNews(DAY, 'cuts');
    const next = addDays(DAY, 1);
    record(next, 'cuts', 60, 300, next);
    expect(takeNews(next, 'cuts')?.best).toBe(false);
    const third = addDays(DAY, 2);
    record(third, 'cuts', 110, 300, third);
    expect(takeNews(third, 'cuts')).toEqual({ streak: 3, best: true });
  });

  it('says nothing for a repeat finish, and nothing about the streak for an earlier lineup', () => {
    record(DAY, 'cuts', 60, 300, DAY);
    takeNews(DAY, 'cuts');
    expect(record(DAY, 'cuts', 200, 300, DAY)).toBe(false);
    expect(takeNews(DAY, 'cuts')).toBeNull();
    record('2026-12-01', 'squads', 4, 4, DAY);
    expect(takeNews('2026-12-01', 'squads')).toBeNull();
  });

  it('flags the first screen after a finish, once', () => {
    expect(takeFinish()).toBe(false);
    record(DAY, 'cuts', 60, 300, DAY);
    expect(takeFinish()).toBe(true);
    expect(takeFinish()).toBe(false);
    record(DAY, 'cuts', 60, 300, DAY);
    expect(takeFinish()).toBe(false);
  });

  it('erasing also lets go of what games hold in memory, so nothing writes itself back', () => {
    let told = 0;
    onErase(() => {
      told += 1;
    });
    startAttempt(DAY, 'nhl', [line()]);
    record(DAY, 'cuts', 60, 300, DAY);
    expect(getAttempt(DAY, 'nhl')).toBeDefined();
    eraseEverything();
    expect(told).toBe(1);
    expect(store.empty()).toBe(true);
    expect(getAttempt(DAY, 'nhl')).toBeUndefined();
    // news about a result that no longer exists is gone as well
    expect(takeNews(DAY, 'cuts')).toBeNull();
    expect(takeFinish()).toBe(false);
  });

  it('measures how much of the day’s card is played, counting a game finished with any pick', () => {
    expect(dayCard(true)).toHaveLength(6);
    expect(dayCard(false)).toHaveLength(5);
    expect(dayProgress(DAY, true)).toMatchObject({ count: 0, total: 6 });
    record(DAY, 'special', 5, 5, DAY);
    record(DAY, 'nameplate@nhl-5', 0, 6, DAY);
    record(DAY, 'cuts', 120, 300, DAY);
    // arcade runs are not part of the card
    record(DAY, 'streak', 4, 30, DAY);
    // and a second pick of the same game does not count twice
    record(DAY, 'cuts@nba-10', 80, 300, DAY);
    const progress = dayProgress(DAY, true);
    expect(progress.count).toBe(3);
    expect(progress.done.filter(Boolean)).toHaveLength(3);
    expect(dayProgress(DAY, false)).toMatchObject({ count: 2, total: 5 });
  });
});
