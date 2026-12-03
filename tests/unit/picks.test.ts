import { describe, expect, it } from 'vitest';
import { dailyChallengeUrl, dailySearch, parseRoute } from '../../src/router';
import { taggedShare } from '../../src/share';
import { DEFAULT_PICK, dailyFor, pickLabel, pickTag, pickedId, splitPickedId, spanStart } from '../../src/shared/picks';
import { createStore } from '../../src/store';

const TODAY = '2026-12-03';

describe('picks', () => {
  it('give each pick its own saved id, keeping the plain name for all leagues and every season', () => {
    expect(pickedId('cuts', DEFAULT_PICK)).toBe('cuts');
    expect(pickedId('cuts', { league: 'nhl', span: '5' })).toBe('cuts@nhl-5');
    expect(splitPickedId('cuts@nba-10')).toEqual({ mode: 'cuts', pick: { league: 'nba', span: '10' } });
    expect(splitPickedId('cuts')).toEqual({ mode: 'cuts', pick: DEFAULT_PICK });
    expect(splitPickedId('cuts@mlb-3')).toBeNull();
  });

  it('name the pick in words and in short', () => {
    expect(pickLabel({ league: 'nfl', span: '10' })).toBe('NFL, last 10 seasons');
    expect(pickLabel(DEFAULT_PICK)).toBe('All leagues, every season');
    expect(pickTag(DEFAULT_PICK)).toBe('');
    expect(pickTag({ league: 'nhl', span: 'all' })).toBe('NHL');
    expect(pickTag({ league: 'all', span: '5' })).toBe('Last 5');
    expect(pickTag({ league: 'nba', span: '5' })).toBe('NBA · Last 5');
  });

  it('count spans back from the latest season on file', () => {
    expect(spanStart('5', 2026)).toBe(2022);
    expect(spanStart('10', 2025)).toBe(2016);
    expect(spanStart('all', 2026)).toBe(Number.NEGATIVE_INFINITY);
  });

  it('find the version in force on a day', () => {
    const versions = [
      { id: 'd1', from: '2026-12-01', through: { nhl: 2026, nba: 2026, nfl: 2025 } },
      { id: 'd2', from: '2027-03-01', through: { nhl: 2026, nba: 2026, nfl: 2026 } },
    ];
    expect(dailyFor(versions, '2026-11-30')).toBeNull();
    expect(dailyFor(versions, '2027-02-28')?.id).toBe('d1');
    expect(dailyFor(versions, '2027-03-01')?.id).toBe('d2');
  });

  it('put the pick on the first line of a share', () => {
    expect(taggedShare('The Daily Tally: Bust\nDec 3\n🎯', 'NHL · Last 5')).toBe('The Daily Tally: Bust (NHL · Last 5)\nDec 3\n🎯');
    expect(taggedShare('The Daily Tally: Bust\nDec 3', '')).toBe('The Daily Tally: Bust\nDec 3');
  });
});

describe('links with a pick', () => {
  it('carry the league and the span, and read back', () => {
    const search = dailySearch('squads', TODAY, { league: 'nba', span: '10' });
    expect(search).toBe('?mode=squads&league=nba&span=10&day=2026-12-03');
    expect(parseRoute(search, TODAY)).toMatchObject({ view: 'mode', mode: 'squads', day: TODAY, pinned: true, pick: { league: 'nba', span: '10' } });
    expect(dailyChallengeUrl('https://thedailytally.dev/?x=1#how', 'cuts', TODAY, { league: 'all', span: '5' })).toBe('https://thedailytally.dev/?mode=cuts&league=all&span=5&day=2026-12-03');
  });

  it('leave the pick open when the link has none, so the last one is used', () => {
    expect(parseRoute('?mode=rank', TODAY)).toMatchObject({ pick: null, pinned: false });
    expect(parseRoute('?mode=rank&league=nhl', TODAY)).toMatchObject({ pick: null });
  });

  it('refuse a league or span that does not exist, and keep "all" for daily games only', () => {
    expect(parseRoute('?mode=bust&league=mlb&span=5', TODAY)).toEqual({ view: 'invalid', reason: 'league', value: 'mlb' });
    expect(parseRoute('?mode=bust&league=nhl&span=3', TODAY)).toEqual({ view: 'invalid', reason: 'span', value: '3' });
    expect(parseRoute('?mode=mystery&league=all', TODAY)).toEqual({ view: 'invalid', reason: 'league', value: 'all' });
    expect(parseRoute('?mode=mystery&league=nba', TODAY)).toMatchObject({ league: 'nba', pick: null });
  });
});

describe('the last pick', () => {
  it('is remembered per game, kept with everything else, and erased with it', () => {
    const memory = new Map<string, string>();
    const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => void memory.set(key, value), removeItem: (key: string) => void memory.delete(key) };
    const store = createStore(storage);
    expect(store.pickFor('cuts')).toBeNull();
    store.setPick('cuts', 'nhl-5');
    expect(createStore(storage).pickFor('cuts')).toBe('nhl-5');
    expect(createStore(storage).pickFor('rank')).toBeNull();
    store.erase();
    expect(createStore(storage).pickFor('cuts')).toBeNull();
  });
});
