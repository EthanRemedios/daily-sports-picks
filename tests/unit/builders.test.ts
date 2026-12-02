import { describe, expect, it } from 'vitest';
import { buildClosest, buildLine, buildMore, comparable } from '../../scripts/lib/generate';
import { TUNING, familiarity, peakFamiliarity, rankWeight, tuningFor } from '../../scripts/lib/tuning';
import { LEAGUES, STATS } from '../../src/shared/catalog';
import { correctChoice, distances, problemsWith } from '../../src/shared/evaluate';
import { loadFacts } from '../../scripts/lib/facts';
import { contentPaths } from '../../scripts/lib/paths';
import { record } from '../helpers/facts';

const facts = loadFacts(contentPaths());

function bandFor(league: string, stat: string) {
  const values = facts.records.filter((entry) => entry.league === league && entry.stat === stat).map((entry) => entry.value);
  return { low: Math.floor(Math.min(...values) * TUNING.plausibleLow), high: Math.ceil(Math.max(...values) * TUNING.plausibleHigh) };
}

describe('higher or lower', () => {
  it('never equals the total, sits on the asked side, is a round number, and stays plausible', () => {
    let built = 0;
    for (const fact of facts.records) {
      const band = bandFor(fact.league, fact.stat);
      const tuning = tuningFor(fact.league, fact.stat);
      for (const target of [0, 1]) {
        const question = buildLine(fact, target, band, 'label');
        if (!question) continue;
        built += 1;
        expect(question.benchmark).not.toBe(fact.value);
        expect(correctChoice(question)).toBe(target);
        expect(target === 0 ? question.benchmark < fact.value : question.benchmark > fact.value).toBe(true);
        expect(question.benchmark % tuning.lineStep).toBe(0);
        expect(Math.abs(question.benchmark - fact.value)).toBeGreaterThanOrEqual(tuning.lineMinGap);
        expect(question.benchmark).toBeGreaterThanOrEqual(band.low);
        expect(question.benchmark).toBeLessThanOrEqual(band.high);
        expect(problemsWith(question)).toEqual([]);
      }
    }
    // Nearly every fact supports both directions.
    expect(built).toBeGreaterThan(facts.records.length * 1.9);
  });

  it('is deterministic for a label and varies between labels', () => {
    const fact = facts.records.find((entry) => entry.league === 'nfl' && entry.stat === 'passing_yards')!;
    const band = bandFor('nfl', 'passing_yards');
    expect(buildLine(fact, 0, band, 'a')).toEqual(buildLine(fact, 0, band, 'a'));
    const seen = new Set(Array.from({ length: 40 }, (_, i) => buildLine(fact, 0, band, `label-${i}`)?.benchmark));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('closest guess', () => {
  it('always has three distinct ascending options with one clearly closest, in the asked position', () => {
    let built = 0;
    let exact = 0;
    for (const fact of facts.records) {
      const band = bandFor(fact.league, fact.stat);
      const tuning = tuningFor(fact.league, fact.stat);
      for (const target of [0, 1, 2]) {
        const question = buildClosest(fact, target, band, 'label');
        if (!question) continue;
        built += 1;
        const [low, mid, high] = question.options;
        expect(low < mid && mid < high).toBe(true);
        expect(mid - low).toBe(high - mid);
        expect(mid - low).toBeGreaterThanOrEqual(tuning.minSpacing);
        expect(question.options.every((option) => option % tuning.optionStep === 0 && option > 0)).toBe(true);
        expect(low).toBeGreaterThanOrEqual(band.low);
        expect(high).toBeLessThanOrEqual(band.high);
        const sorted = [...distances(fact.value, question.options)].sort((x, y) => x - y);
        expect(sorted[1]! - sorted[0]!).toBeGreaterThanOrEqual(1);
        expect(correctChoice(question)).toBe(target);
        expect(problemsWith(question)).toEqual([]);
        if (sorted[0] === 0) exact += 1;
      }
    }
    expect(built).toBeGreaterThan(facts.records.length * 2);
    // The nearest option is usually an estimate, not the answer itself.
    expect(exact / built).toBeLessThan(0.35);
  });

  it('refuses when no plausible set of options exists', () => {
    const fact = record({ league: 'nfl', stat: 'receiving_tds', season: 2024, playerId: 'x', value: 8 });
    expect(buildClosest(fact, 0, { low: 8, high: 9 }, 'label')).toBeNull();
    expect(buildLine(fact, 0, { low: 8, high: 9 }, 'label')).toBeNull();
  });
});

describe('who had more', () => {
  const a = record({ league: 'nhl', stat: 'goals', season: 2024, playerId: 'a', value: 50, role: 'F' });
  const b = record({ league: 'nhl', stat: 'goals', season: 2024, playerId: 'b', value: 46, role: 'F' });

  it('puts the larger total in the asked position', () => {
    expect(correctChoice(buildMore(a, b, 0)!)).toBe(0);
    expect(buildMore(a, b, 0)!.a.id).toBe('a');
    expect(correctChoice(buildMore(a, b, 1)!)).toBe(1);
    expect(buildMore(a, b, 1)!.b.id).toBe('a');
    expect(buildMore(a, b, 0)!.key).toBe(buildMore(a, b, 1)!.key);
    expect(buildMore(b, a, 0)).toBeNull(); // caller must pass the larger total first
    expect(buildMore(a, { ...b, value: 50 }, 0)).toBeNull();
  });

  it('compares only like with like', () => {
    expect(comparable(a, b)).toBe(true);
    expect(comparable(a, { ...b, value: 50 })).toBe(false); // equal totals
    expect(comparable(a, { ...b, role: 'D' })).toBe(false); // different role
    expect(comparable({ ...a, role: 'unknown' }, { ...b, role: 'unknown' })).toBe(false);
    expect(comparable(a, { ...b, season: 2023 })).toBe(false); // different season
    expect(comparable(a, { ...b, stat: 'assists' })).toBe(false); // different stat
    expect(comparable(a, { ...b, value: 30 })).toBe(false); // not a close call
    expect(comparable(a, { ...a })).toBe(false); // same player
  });
});

describe('tuning', () => {
  it('covers every stat in the catalog', () => {
    for (const league of LEAGUES) for (const stat of STATS[league]) expect(() => tuningFor(league, stat.key)).not.toThrow();
  });

  it('weights stars above role players', () => {
    expect(rankWeight(1)).toBe(1);
    expect(rankWeight(7)).toBeCloseTo(0.5);
    expect(rankWeight(40)).toBeLessThan(0.15);
    expect(peakFamiliarity(1)).toBe(1);
    expect(peakFamiliarity(11)).toBe(0);
    expect(familiarity(2, 15, 30)).toBeCloseTo(2 / 15);
    expect(familiarity(1, 15, 2)).toBe(1); // one great season is enough to be known
    expect(familiarity(0, 15, 40)).toBe(TUNING.familiarityFloor);
  });
});
