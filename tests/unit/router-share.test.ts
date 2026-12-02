import { describe, expect, it } from 'vitest';
import { challengeUrl, parseRoute, roundSearch } from '../../src/router';
import { buildShareText, shareText } from '../../src/share';

const TODAY = '2026-12-05';

describe('links', () => {
  it('opens the home screen with no query', () => {
    expect(parseRoute('', TODAY)).toEqual({ view: 'home' });
    expect(parseRoute('?utm_source=chat', TODAY)).toEqual({ view: 'home' });
  });

  it('opens an exact dated round', () => {
    expect(parseRoute('?day=2027-01-15&round=nba', TODAY)).toEqual({ view: 'round', day: '2027-01-15', round: 'nba', pinned: true });
    expect(parseRoute('?round=mixed&day=2026-12-01', TODAY)).toEqual({ view: 'round', day: '2026-12-01', round: 'mixed', pinned: true });
  });

  it('fixes a round link without a day to the current UTC day', () => {
    expect(parseRoute('?round=nfl', TODAY)).toEqual({ view: 'round', day: TODAY, round: 'nfl', pinned: false });
  });

  it('opens one day or the archive', () => {
    expect(parseRoute('?day=2026-12-01', TODAY)).toEqual({ view: 'day', day: '2026-12-01' });
    expect(parseRoute('?view=archive', TODAY)).toEqual({ view: 'archive' });
  });

  it('rejects days and rounds that do not exist', () => {
    for (const day of ['2026-02-30', '2026-13-01', 'tomorrow', '', '2026-12-1', '20261201', '2026-12-01%20']) {
      expect(parseRoute(`?day=${day}&round=nba`, TODAY), day).toMatchObject({ view: 'invalid', reason: 'day' });
    }
    for (const round of ['mlb', 'NBA', '', 'nba ', 'nhl,nba']) {
      expect(parseRoute(`?day=2026-12-01&round=${encodeURIComponent(round)}`, TODAY), round).toMatchObject({ view: 'invalid', reason: 'round' });
    }
    expect(parseRoute('?round=soccer', TODAY)).toEqual({ view: 'invalid', reason: 'round', value: 'soccer' });
  });

  it('builds the exact challenge link, whatever page it starts from', () => {
    expect(roundSearch('2027-01-15', 'nba')).toBe('?day=2027-01-15&round=nba');
    expect(challengeUrl('https://example.com/', '2027-01-15', 'nba')).toBe('https://example.com/?day=2027-01-15&round=nba');
    expect(challengeUrl('https://example.com/?day=2026-12-01&round=nhl#how', '2027-01-15', 'nba')).toBe('https://example.com/?day=2027-01-15&round=nba');
    expect(challengeUrl('https://example.com/games/picks/index.html?view=archive', '2026-12-01', 'mixed')).toBe(
      'https://example.com/games/picks/index.html?day=2026-12-01&round=mixed',
    );
    // A shared link parses back to the same round.
    const url = new URL(challengeUrl('https://example.com/', '2026-12-09', 'nfl'));
    expect(parseRoute(url.search, TODAY)).toEqual({ view: 'round', day: '2026-12-09', round: 'nfl', pinned: true });
  });
});

describe('share text', () => {
  const url = 'https://example.com/?day=2026-12-01&round=nba';

  it('names the league and date, shows one square per question, and ends with the link', () => {
    const text = buildShareText({ round: 'nba', day: '2026-12-01', results: [true, false, true, true, false], url });
    expect(text.split('\n')).toEqual(['Daily Sports Picks: NBA', 'Tue, Dec 1, 2026', '🟩⬛🟩🟩⬛ 3/5', url]);
  });

  it('covers every score and the mixed round', () => {
    const all = (hit: boolean) => Array<boolean>(5).fill(hit);
    expect(buildShareText({ round: 'mixed', day: '2026-12-14', results: all(true), url })).toContain('Mixed');
    expect(buildShareText({ round: 'nhl', day: '2026-12-14', results: all(true), url })).toContain('🟩🟩🟩🟩🟩 5/5');
    expect(buildShareText({ round: 'nfl', day: '2026-12-14', results: all(false), url })).toContain('⬛⬛⬛⬛⬛ 0/5');
  });

  it('gives nothing away: no names, no totals', () => {
    const text = buildShareText({ round: 'nhl', day: '2026-12-01', results: [false, true, true, false, true], url });
    expect(text).not.toMatch(/goals|points|assists|yards|Higher|Lower/i);
    expect(text.split('\n')).toHaveLength(4);
  });
});

describe('share, copy, manual fallback', () => {
  const abort = () => Promise.reject(new DOMException('closed', 'AbortError'));
  const fail = () => Promise.reject(new DOMException('nope', 'NotAllowedError'));

  it('uses the native share sheet when asked and available', async () => {
    const shared: string[] = [];
    const outcome = await shareText('hello', true, { share: async (data) => void shared.push(data.text), writeText: async () => undefined });
    expect(outcome).toBe('shared');
    expect(shared).toEqual(['hello']);
  });

  it('does nothing more when the person closes the share sheet', async () => {
    let copied = false;
    const outcome = await shareText('hello', true, { share: abort, writeText: async () => void (copied = true) });
    expect(outcome).toBe('cancelled');
    expect(copied).toBe(false);
  });

  it('falls back to copying when sharing fails or is missing', async () => {
    const copied: string[] = [];
    const writeText = async (text: string) => void copied.push(text);
    expect(await shareText('one', true, { share: fail, writeText })).toBe('copied');
    expect(await shareText('two', true, { writeText })).toBe('copied');
    expect(await shareText('three', false, { share: async () => undefined, writeText })).toBe('copied');
    expect(copied).toEqual(['one', 'two', 'three']);
  });

  it('asks for a manual copy when nothing else works', async () => {
    expect(await shareText('hello', true, {})).toBe('manual');
    expect(await shareText('hello', false, { writeText: fail })).toBe('manual');
    expect(await shareText('hello', true, { share: fail, writeText: fail })).toBe('manual');
  });
});
