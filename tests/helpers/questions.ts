import { SCOPE } from '../../src/shared/catalog';
import { canonicalKey } from '../../src/shared/keys';
import type { ClosestQuestion, LineQuestion, MoreQuestion } from '../../src/shared/types';

/** Small hand-made questions for unit tests. Values are illustrative, not sourced. */

const base = { id: 't:nhl:1', league: 'nhl' as const, stat: 'goals', unit: 'goals', season: 2024, seasonLabel: '2023–24', scope: SCOPE, source: 'test' };

export function more(aValue = 69, bValue = 57): MoreQuestion {
  return {
    ...base,
    key: canonicalKey('nhl', 'goals', SCOPE, 2024, ['A', 'B']),
    mechanic: 'more',
    a: { id: 'A', name: 'Player A', value: aValue },
    b: { id: 'B', name: 'Player B', value: bValue },
  };
}

export function line(value = 52, benchmark = 50): LineQuestion {
  return {
    ...base,
    key: canonicalKey('nhl', 'goals', SCOPE, 2024, ['A']),
    mechanic: 'line',
    subject: { id: 'A', name: 'Player A', value },
    benchmark,
  };
}

export function closest(value = 44, options: [number, number, number] = [38, 46, 54]): ClosestQuestion {
  return {
    ...base,
    key: canonicalKey('nhl', 'goals', SCOPE, 2024, ['A']),
    mechanic: 'closest',
    subject: { id: 'A', name: 'Player A', value },
    options,
  };
}
