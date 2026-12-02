import { describe, expect, it } from 'vitest';
import { readCsv, readCsvRows, wholeNumber } from '../../scripts/lib/csv';
import { hash32, mulberry32, rngFor, shuffled, unitFor, weightedIndex } from '../../scripts/lib/rng';

describe('CSV reader', () => {
  it('reads quoted fields, doubled quotes, embedded commas and newlines', () => {
    const text = 'id,name,note\r\n1,"O\'Reilly, Ryan","said ""hi"""\n2,Plain,"two\nlines"\n';
    expect([...readCsv(text)]).toEqual([
      { id: '1', name: "O'Reilly, Ryan", note: 'said "hi"' },
      { id: '2', name: 'Plain', note: 'two\nlines' },
    ]);
  });

  it('handles empty fields, a missing final newline and a byte-order mark', () => {
    expect([...readCsvRows('a,,c\n,,')]).toEqual([
      ['a', '', 'c'],
      ['', '', ''],
    ]);
    expect([...readCsv('\ufeffx,y\n1,2')]).toEqual([{ x: '1', y: '2' }]);
  });

  it('fails loudly on a ragged row or an unterminated quote', () => {
    expect(() => [...readCsv('a,b\n1,2,3\n')]).toThrow(/fields/);
    expect(() => [...readCsvRows('a,"b\n')]).toThrow(/quoted/);
  });

  it('parses whole numbers only', () => {
    expect(wholeNumber('69', 'goals')).toBe(69);
    expect(wholeNumber('2370.0', 'points')).toBe(2370);
    for (const bad of ['', ' ', 'NA', '12.5', 'abc', 'Infinity']) expect(() => wholeNumber(bad, 'x'), bad).toThrow();
  });
});

describe('seeded randomness', () => {
  it('is reproducible', () => {
    const a = mulberry32(hash32('seed'));
    const b = mulberry32(hash32('seed'));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(unitFor('x', 1)).toBe(unitFor('x', 1));
    expect(unitFor('x', 1)).not.toBe(unitFor('x', 2));
    expect(shuffled([1, 2, 3, 4, 5], rngFor('s'))).toEqual(shuffled([1, 2, 3, 4, 5], rngFor('s')));
  });

  it('keeps every item when shuffling and stays inside [0, 1)', () => {
    const rng = rngFor('range');
    for (let i = 0; i < 1000; i += 1) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(shuffled([3, 1, 2], rngFor('k')).sort()).toEqual([1, 2, 3]);
  });

  it('picks by weight and never picks a zero weight', () => {
    const rng = rngFor('weights');
    const counts: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 3000; i += 1) counts[weightedIndex([1, 0, 3], rng) as 0 | 1 | 2] += 1;
    expect(counts[1]).toBe(0);
    expect(counts[2]).toBeGreaterThan(counts[0] * 2);
    expect(weightedIndex([], rng)).toBe(-1);
    expect(weightedIndex([0, 0], rng)).toBe(-1);
  });
});
