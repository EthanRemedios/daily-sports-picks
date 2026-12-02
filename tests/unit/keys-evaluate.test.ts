import { describe, expect, it } from 'vitest';
import { SCOPE } from '../../src/shared/catalog';
import { choiceCount, correctChoice, distances, isCorrect, problemsWith } from '../../src/shared/evaluate';
import { canonicalKey, factKey, factKeysOf, keyOf, matchupKey, matchupOf } from '../../src/shared/keys';
import { closest, line, more } from '../helpers/questions';

describe('canonical keys', () => {
  it('is the same for a reversed pair', () => {
    expect(canonicalKey('nhl', 'goals', SCOPE, 2024, ['8479318', '8477933'])).toBe(canonicalKey('nhl', 'goals', SCOPE, 2024, ['8477933', '8479318']));
    const forward = more(69, 57);
    const reversed = { ...forward, a: forward.b, b: forward.a };
    expect(keyOf(reversed)).toBe(keyOf(forward));
  });

  it('ignores the mechanic, the benchmark and the options', () => {
    // Same player, stat and season: a new threshold or new choices is not a new question.
    expect(keyOf(line(52, 50))).toBe(keyOf(line(52, 55)));
    expect(keyOf(closest(52, [40, 50, 60]))).toBe(keyOf(closest(52, [46, 52, 58])));
    expect(keyOf(line(52, 50))).toBe(keyOf(closest(52, [40, 50, 60])));
    expect(keyOf(line(52, 50))).toBe(factKey('nhl', 'goals', SCOPE, 2024, 'A'));
  });

  it('changes with league, stat, season or subject', () => {
    const key = canonicalKey('nhl', 'goals', SCOPE, 2024, ['A', 'B']);
    expect(canonicalKey('nba', 'goals', SCOPE, 2024, ['A', 'B'])).not.toBe(key);
    expect(canonicalKey('nhl', 'assists', SCOPE, 2024, ['A', 'B'])).not.toBe(key);
    expect(canonicalKey('nhl', 'goals', SCOPE, 2023, ['A', 'B'])).not.toBe(key);
    expect(canonicalKey('nhl', 'goals', SCOPE, 2024, ['A', 'C'])).not.toBe(key);
    expect(canonicalKey('nhl', 'goals', SCOPE, 2024, ['A'])).not.toBe(key);
  });

  it('refuses a key with no subject or a repeated subject', () => {
    expect(() => canonicalKey('nhl', 'goals', SCOPE, 2024, [])).toThrow();
    expect(() => canonicalKey('nhl', 'goals', SCOPE, 2024, ['A', 'A'])).toThrow();
  });

  it('gives a pair two fact keys and one matchup, the same in either order', () => {
    const question = more();
    expect(factKeysOf(question)).toEqual([factKey('nhl', 'goals', SCOPE, 2024, 'A'), factKey('nhl', 'goals', SCOPE, 2024, 'B')]);
    expect(matchupOf(question)).toBe(matchupKey('nhl', 'B', 'A'));
    expect(matchupOf(line())).toBeNull();
    expect(() => matchupKey('nhl', 'A', 'A')).toThrow();
  });
});

describe('scoring from the numbers', () => {
  it('who had more: the larger total wins', () => {
    expect(correctChoice(more(69, 57))).toBe(0);
    expect(correctChoice(more(57, 69))).toBe(1);
    expect(isCorrect(more(57, 69), 1)).toBe(true);
    expect(isCorrect(more(57, 69), 0)).toBe(false);
    expect(choiceCount(more())).toBe(2);
  });

  it('higher or lower: compares the total with the benchmark', () => {
    expect(correctChoice(line(52, 50))).toBe(0);
    expect(correctChoice(line(48, 50))).toBe(1);
  });

  it('closest guess: the option with the smallest distance wins', () => {
    expect(distances(44, [38, 46, 54])).toEqual([6, 2, 10]);
    expect(correctChoice(closest(44, [38, 46, 54]))).toBe(1);
    expect(correctChoice(closest(44, [43, 52, 61]))).toBe(0);
    expect(correctChoice(closest(44, [26, 35, 44]))).toBe(2);
    expect(choiceCount(closest())).toBe(3);
  });

  it('reports every way a question could be unfair', () => {
    expect(problemsWith(more(69, 57))).toEqual([]);
    expect(problemsWith(line(52, 50))).toEqual([]);
    expect(problemsWith(closest(44, [38, 46, 54]))).toEqual([]);

    expect(problemsWith(more(60, 60)).join()).toMatch(/equal/);
    expect(problemsWith({ ...more(), b: more().a }).join()).toMatch(/same player/);
    expect(problemsWith(line(50, 50)).join()).toMatch(/benchmark equals/);
    expect(problemsWith(line(5, 0)).join()).toMatch(/not positive/);
    expect(problemsWith(closest(44, [40, 48, 56])).join()).toMatch(/equally close/);
    expect(problemsWith(closest(44, [40, 40, 56])).join()).toMatch(/not distinct/);
    expect(problemsWith(closest(44, [56, 46, 38])).join()).toMatch(/not ascending/);
    expect(problemsWith(closest(4, [0, 4, 8])).join()).toMatch(/not positive/);
    expect(problemsWith(more(Number.NaN, 5)).join()).toMatch(/finite/);
  });
});
