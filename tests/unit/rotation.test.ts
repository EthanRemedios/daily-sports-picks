import { describe, expect, it } from 'vitest';
import { TARGET_CYCLE_DAYS, TARGETS_PER_CYCLE, eraOfSeason, planDay, type Slot } from '../../scripts/lib/rotation';
import { LEAGUES, MECHANICS, QUESTIONS_PER_DAY, QUESTIONS_PER_ROUND, ROUNDS, STATS } from '../../src/shared/catalog';
import { dayNumber, dayRange } from '../../src/shared/dates';

const SEED = 'test-seed';

function count<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const item of items) out.set(key(item), (out.get(key(item)) ?? 0) + 1);
  return out;
}

/** How often each thing appears, smallest first: [1, 2, 2] means one thing once and two things twice. */
function tally<T>(items: readonly T[], key: (item: T) => string): number[] {
  return [...count(items, key).values()].sort((x, y) => x - y);
}

describe('daily rotation', () => {
  const days = dayRange('2026-12-01', 216);
  const plans = days.map((day) => ({ day, slots: planDay(day, SEED) }));
  const leagueSlots = (slots: readonly Slot[]) => slots.filter((slot) => slot.round !== 'mixed');
  const mixedSlots = (slots: readonly Slot[]) => slots.filter((slot) => slot.round === 'mixed');

  it('fills four rounds of five, every round using every mechanic and none more than twice', () => {
    expect(QUESTIONS_PER_ROUND).toBe(5);
    for (const { day, slots } of plans) {
      expect(slots, day).toHaveLength(QUESTIONS_PER_DAY);
      for (const round of ROUNDS) {
        const own = slots.filter((slot) => slot.round === round);
        expect(own.map((slot) => slot.index)).toEqual([0, 1, 2, 3, 4]);
        expect(tally(own, (slot) => slot.mechanic), `${day} ${round}`).toEqual([1, 2, 2]);
      }
    }
  });

  it('keeps a league round to its league, with every stat and every era, and never the same kind of question about the same stat twice', () => {
    for (const { day, slots } of plans) {
      for (const league of LEAGUES) {
        const own = slots.filter((slot) => slot.round === league);
        expect(own.every((slot) => slot.league === league), `${day} ${league}`).toBe(true);
        for (const slot of own) expect(STATS[league].some((stat) => stat.key === slot.stat)).toBe(true);
        expect(tally(own, (slot) => slot.stat), `${day} ${league} stats`).toEqual([1, 2, 2]);
        expect(tally(own, (slot) => String(slot.era)), `${day} ${league} eras`).toEqual([1, 2, 2]);
        expect(new Set(own.map((slot) => `${slot.mechanic}|${slot.stat}`)).size, `${day} ${league} pairs`).toBe(5);
        // a mechanic or a stat that appears twice gets two different eras
        for (const key of [(slot: Slot) => slot.mechanic, (slot: Slot) => slot.stat]) {
          for (const twice of new Set(own.map(key))) {
            const eras = own.filter((slot) => key(slot) === twice).map((slot) => slot.era);
            expect(new Set(eras).size, `${day} ${league} ${twice}`).toBe(eras.length);
          }
        }
      }
    }
  });

  it('gives the mixed round every league, none more than twice, with two different mechanics and stats for a league that appears twice', () => {
    for (const { day, slots } of plans) {
      const mixed = mixedSlots(slots);
      expect(tally(mixed, (slot) => slot.league), day).toEqual([1, 2, 2]);
      expect(tally(mixed, (slot) => String(slot.era)), day).toEqual([1, 2, 2]);
      for (const league of LEAGUES) {
        const own = mixed.filter((slot) => slot.league === league);
        expect(new Set(own.map((slot) => slot.mechanic)).size, `${day} ${league}`).toBe(own.length);
        expect(new Set(own.map((slot) => slot.stat)).size, `${day} ${league}`).toBe(own.length);
        for (const slot of own) expect(STATS[league].some((stat) => stat.key === slot.stat)).toBe(true);
      }
    }
  });

  it('never asks two questions in a row of the same kind, about the same stat, or (in the mixed round) from the same league', () => {
    for (const { day, slots } of plans) {
      for (const round of ROUNDS) {
        const own = slots.filter((slot) => slot.round === round);
        for (let i = 1; i < own.length; i += 1) {
          const [before, after] = [own[i - 1]!, own[i]!];
          expect(after.mechanic, `${day} ${round} ${i}`).not.toBe(before.mechanic);
          if (round === 'mixed') expect(after.league, `${day} mixed ${i}`).not.toBe(before.league);
          else expect(after.stat, `${day} ${round} ${i}`).not.toBe(before.stat);
        }
      }
    }
  });

  it('asks every mechanic six or seven times a day, five of them in the league rounds', () => {
    for (const { day, slots } of plans) {
      expect(tally(leagueSlots(slots), (slot) => slot.mechanic), day).toEqual([5, 5, 5]);
      expect(tally(slots, (slot) => slot.mechanic), day).toEqual([6, 7, 7]);
      // the three league rounds each have a different mechanic as the one asked once
      const singles = LEAGUES.map((league) => {
        const counts = count(slots.filter((slot) => slot.round === league), (slot) => slot.mechanic);
        return [...counts].find(([, n]) => n === 1)![0];
      });
      expect(new Set(singles).size, day).toBe(3);
    }
  });

  it('changes every round from one day to the next', () => {
    const lineOf = (i: number, round: string) =>
      plans[i]!.slots.filter((slot) => slot.round === round).map((slot) => `${slot.league}:${slot.mechanic}:${slot.stat}`).join(',');
    for (const round of ROUNDS) {
      for (let i = 1; i < plans.length; i += 1) expect(lineOf(i, round), `${round} day ${i}`).not.toBe(lineOf(i - 1, round));
      // no round shape comes back within nine days
      for (let start = 0; start + 9 <= 90; start += 1) {
        const seen = new Set(Array.from({ length: 9 }, (_, i) => lineOf(start + i, round)));
        expect(seen.size, `${round} from day ${start}`).toBe(9);
      }
    }
  });

  it('spreads every league, mechanic, stat and era evenly, wherever a stretch starts', () => {
    const windows = (length: number) => Array.from({ length: plans.length - length + 1 }, (_, start) => plans.slice(start, start + length).flatMap((plan) => plan.slots));
    const even = (slots: readonly Slot[], key: (slot: Slot) => string, keys: number, each: number) => {
      const counts = count(slots, key);
      expect(counts.size).toBe(keys);
      expect([...new Set(counts.values())]).toEqual([each]);
    };

    // any nine days: every kind of question about every stat, and every league with every mechanic in the mixed round
    for (const slots of windows(9)) {
      even(leagueSlots(slots), (slot) => `${slot.league}|${slot.mechanic}|${slot.stat}`, 27, 5);
      even(mixedSlots(slots), (slot) => `${slot.league}|${slot.mechanic}`, 9, 5);
    }
    // any 27 days: eras too
    for (const slots of windows(27)) {
      even(leagueSlots(slots), (slot) => `${slot.league}|${slot.mechanic}|${slot.era}`, 27, 15);
      even(leagueSlots(slots), (slot) => `${slot.league}|${slot.stat}|${slot.era}`, 27, 15);
      even(mixedSlots(slots), (slot) => `${slot.league}|${slot.stat}`, 9, 15);
      even(mixedSlots(slots), (slot) => `${slot.league}|${slot.era}`, 9, 15);
      even(mixedSlots(slots), (slot) => `${slot.mechanic}|${slot.era}`, 9, 15);
    }
    // any 54 days: every combination of all three
    for (const slots of windows(54)) {
      even(leagueSlots(slots), (slot) => `${slot.league}|${slot.mechanic}|${slot.stat}|${slot.era}`, 81, 10);
      even(mixedSlots(slots), (slot) => `${slot.league}|${slot.mechanic}|${slot.stat}`, 27, 10);
    }
  });

  it('balances where the correct answer sits', () => {
    const slots = plans.flatMap((plan) => plan.slots);
    for (const mechanic of MECHANICS) {
      const choices = mechanic === 'closest' ? 3 : 2;
      const own = slots.filter((slot) => slot.mechanic === mechanic);
      const counts = count(own, (slot) => String(slot.target));
      expect(counts.size).toBe(choices);
      for (const value of counts.values()) expect(Math.abs(value - own.length / choices)).toBeLessThanOrEqual(2);
    }
  });

  it('is exactly even over each nine-day cycle, because each mechanic takes its answer positions from one continuous sequence', () => {
    const first = plans.findIndex((plan) => dayNumber(plan.day) % TARGET_CYCLE_DAYS === 0);
    let cycles = 0;
    for (let start = first; start + TARGET_CYCLE_DAYS <= plans.length; start += TARGET_CYCLE_DAYS) {
      const slots = plans.slice(start, start + TARGET_CYCLE_DAYS).flatMap((plan) => plan.slots);
      for (const mechanic of MECHANICS) {
        const choices = mechanic === 'closest' ? 3 : 2;
        const own = slots.filter((slot) => slot.mechanic === mechanic);
        expect(own).toHaveLength(TARGETS_PER_CYCLE);
        expect([...count(own, (slot) => String(slot.target)).values()]).toEqual(Array<number>(choices).fill(TARGETS_PER_CYCLE / choices));
      }
      cycles += 1;
    }
    expect(cycles).toBeGreaterThanOrEqual(20);
  });

  it('keeps any 14-day stretch close to even, wherever it starts', () => {
    for (let start = 0; start + 14 <= plans.length; start += 1) {
      const window = plans.slice(start, start + 14).flatMap((plan) => plan.slots);
      for (const mechanic of MECHANICS) {
        const values = [...count(window.filter((slot) => slot.mechanic === mechanic), (slot) => String(slot.target)).values()];
        expect(Math.max(...values) - Math.min(...values), `${mechanic} from day ${start}`).toBeLessThanOrEqual(mechanic === 'closest' ? 2 : 4);
      }
    }
  });

  it('never makes one day lopsided, and never repeats a pattern often enough to learn', () => {
    const patterns = new Map<string, Set<string>>();
    for (const { day, slots } of plans) {
      for (const mechanic of MECHANICS) {
        const targets = slots.filter((slot) => slot.mechanic === mechanic).map((slot) => slot.target);
        const perChoice = count(targets, String);
        if (mechanic === 'closest') {
          expect(perChoice.size, `${day} closest`).toBe(3); // every position is correct at least once a day
          expect(Math.max(...perChoice.values())).toBeLessThanOrEqual(3);
        } else {
          expect(perChoice.size, `${day} ${mechanic}`).toBe(2);
          expect(Math.min(...perChoice.values()), `${day} ${mechanic}`).toBeGreaterThanOrEqual(2); // never worse than 5 to 2
        }
        if (!patterns.has(mechanic)) patterns.set(mechanic, new Set());
        patterns.get(mechanic)!.add(targets.join(''));
      }
    }
    // Many different daily patterns occur, so a fixed habit cannot beat the game.
    expect(patterns.get('more')!.size).toBeGreaterThanOrEqual(30);
    expect(patterns.get('line')!.size).toBeGreaterThanOrEqual(30);
    expect(patterns.get('closest')!.size).toBeGreaterThanOrEqual(60);
  });

  it('is a pure function of the date and the seed', () => {
    expect(planDay('2027-03-09', SEED)).toEqual(planDay('2027-03-09', SEED));
    const targets = (seed: string) => dayRange('2027-03-01', 30).flatMap((day) => planDay(day, seed).map((slot) => slot.target)).join('');
    expect(targets('a')).not.toBe(targets('b'));
    // The structure does not depend on the seed, only the answer positions do.
    const shape = (seed: string) => planDay('2027-03-09', seed).map((slot) => `${slot.round}${slot.index}${slot.league}${slot.mechanic}${slot.stat}${slot.era}`);
    expect(shape('a')).toEqual(shape('b'));
    // A day's plan is the same whichever day a batch starts on.
    const alone = planDay('2027-03-09', SEED);
    const inBatch = dayRange('2027-02-20', 30).map((day) => planDay(day, SEED))[17];
    expect(inBatch).toEqual(alone);
  });

  it('splits seasons into three eras', () => {
    const seasons = Array.from({ length: 15 }, (_, i) => 2012 + i);
    expect(seasons.map((season) => eraOfSeason(seasons, season))).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
    const nba = Array.from({ length: 25 }, (_, i) => 2002 + i);
    const eras = nba.map((season) => eraOfSeason(nba, season));
    expect(new Set(eras)).toEqual(new Set([0, 1, 2]));
    expect(eras).toEqual([...eras].sort());
    expect(() => eraOfSeason(seasons, 1999)).toThrow();
  });
});
