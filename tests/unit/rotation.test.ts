import { describe, expect, it } from 'vitest';
import { eraOfSeason, planDay } from '../../scripts/lib/rotation';
import { LEAGUES, MECHANICS, ROUNDS, STATS } from '../../src/shared/catalog';
import { dayRange } from '../../src/shared/dates';

const SEED = 'test-seed';

function count<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const item of items) out.set(key(item), (out.get(key(item)) ?? 0) + 1);
  return out;
}

describe('daily rotation', () => {
  const days = dayRange('2026-12-01', 180);
  const plans = days.map((day) => ({ day, slots: planDay(day, SEED) }));

  it('fills four rounds of three, every round using all three mechanics', () => {
    for (const { day, slots } of plans) {
      expect(slots, day).toHaveLength(12);
      for (const round of ROUNDS) {
        const own = slots.filter((slot) => slot.round === round);
        expect(own.map((slot) => slot.index)).toEqual([0, 1, 2]);
        expect(new Set(own.map((slot) => slot.mechanic)).size, `${day} ${round}`).toBe(3);
      }
    }
  });

  it('keeps league rounds to one league and gives the mixed round one question per league', () => {
    for (const { day, slots } of plans) {
      for (const league of LEAGUES) {
        const own = slots.filter((slot) => slot.round === league);
        expect(own.every((slot) => slot.league === league), `${day} ${league}`).toBe(true);
        expect(new Set(own.map((slot) => slot.stat)).size).toBe(3);
        expect(new Set(own.map((slot) => slot.era)).size).toBe(3);
        for (const slot of own) expect(STATS[league].some((stat) => stat.key === slot.stat)).toBe(true);
      }
      const mixed = slots.filter((slot) => slot.round === 'mixed');
      expect(new Set(mixed.map((slot) => slot.league)).size, day).toBe(3);
    }
  });

  it('rotates mechanic order and league assignments from day to day', () => {
    const orderOf = (i: number, round: string) =>
      plans[i]!.slots.filter((slot) => slot.round === round).map((slot) => `${slot.league}:${slot.mechanic}`).join(',');
    for (const round of ROUNDS) {
      const seen = new Set(plans.slice(0, 6).map((_, i) => orderOf(i, round)));
      expect(seen.size, round).toBe(6); // six different orders in six days
      for (let i = 1; i < 30; i += 1) expect(orderOf(i, round)).not.toBe(orderOf(i - 1, round));
    }
  });

  it('spreads every league, mechanic, stat and era evenly over an 18-day cycle', () => {
    for (let start = 0; start + 18 <= 90; start += 18) {
      const slots = plans.slice(start, start + 18).flatMap((plan) => plan.slots);
      const league = slots.filter((slot) => slot.round !== 'mixed');
      const mixed = slots.filter((slot) => slot.round === 'mixed');
      for (const [group, expected] of [
        [league, 6],
        [mixed, 2],
      ] as const) {
        for (const key of [
          (slot: (typeof slots)[number]) => `${slot.league}|${slot.mechanic}|${slot.stat}`,
          (slot: (typeof slots)[number]) => `${slot.league}|${slot.mechanic}|${slot.era}`,
          (slot: (typeof slots)[number]) => `${slot.league}|${slot.stat}|${slot.era}`,
        ]) {
          const counts = count([...group], key);
          expect(counts.size).toBe(27);
          expect([...new Set(counts.values())]).toEqual([expected]);
        }
      }
      const position = count(mixed, (slot) => `${slot.index}|${slot.league}`);
      expect([...new Set(position.values())]).toEqual([6]);
    }
  });

  it('balances where the correct answer sits', () => {
    const slots = plans.flatMap((plan) => plan.slots);
    for (const mechanic of MECHANICS) {
      const choices = mechanic === 'closest' ? 3 : 2;
      const counts = count(slots.filter((slot) => slot.mechanic === mechanic), (slot) => String(slot.target));
      expect(counts.size).toBe(choices);
      const expected = (days.length * 4) / choices;
      for (const value of counts.values()) expect(Math.abs(value - expected)).toBeLessThanOrEqual(2);
    }
  });

  it('keeps any 14-day stretch close to even, wherever it starts', () => {
    for (let start = 0; start + 14 <= plans.length; start += 1) {
      const window = plans.slice(start, start + 14).flatMap((plan) => plan.slots);
      for (const mechanic of MECHANICS) {
        const counts = count(window.filter((slot) => slot.mechanic === mechanic), (slot) => String(slot.target));
        const values = [...counts.values()];
        expect(Math.max(...values) - Math.min(...values), `${mechanic} from day ${start}`).toBeLessThanOrEqual(4);
      }
    }
  });

  it('never makes one day lopsided, and never repeats a pattern often enough to learn', () => {
    const patterns = new Map<string, Set<string>>();
    for (const { day, slots } of plans) {
      for (const mechanic of MECHANICS) {
        const targets = slots.filter((slot) => slot.mechanic === mechanic).map((slot) => slot.target);
        expect(targets, `${day} ${mechanic}`).toHaveLength(4);
        const perChoice = count(targets, String);
        if (mechanic === 'closest') {
          expect(perChoice.size).toBe(3); // every position is correct at least once a day
        } else {
          expect(Math.max(...perChoice.values())).toBeLessThanOrEqual(3); // never 4-0
        }
        if (!patterns.has(mechanic)) patterns.set(mechanic, new Set());
        patterns.get(mechanic)!.add(targets.join(''));
      }
    }
    // Many different daily patterns occur, so a fixed habit cannot beat the game.
    expect(patterns.get('more')!.size).toBeGreaterThanOrEqual(10);
    expect(patterns.get('line')!.size).toBeGreaterThanOrEqual(10);
    expect(patterns.get('closest')!.size).toBeGreaterThanOrEqual(20);
  });

  it('is a pure function of the date and the seed', () => {
    expect(planDay('2027-03-09', SEED)).toEqual(planDay('2027-03-09', SEED));
    const targets = (seed: string) => dayRange('2027-03-01', 30).flatMap((day) => planDay(day, seed).map((slot) => slot.target)).join('');
    expect(targets('a')).not.toBe(targets('b'));
    // The structure does not depend on the seed, only the answer positions do.
    const shape = (seed: string) => planDay('2027-03-09', seed).map((slot) => `${slot.round}${slot.index}${slot.league}${slot.mechanic}${slot.stat}${slot.era}`);
    expect(shape('a')).toEqual(shape('b'));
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
