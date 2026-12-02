import { describe, expect, it } from 'vitest';
import { POOL_DEPTH, SEASONS, SOURCES, type SeasonSpec } from '../../scripts/import/config';
import { GOLDEN, checkGolden } from '../../scripts/import/golden';
import { normalizeNbaSeason, normalizeNflSeason, normalizeNhlSeason, type SeasonFile } from '../../scripts/import/normalize';
import { factProblems, loadFacts, recordKey } from '../../scripts/lib/facts';
import { contentPaths } from '../../scripts/lib/paths';
import { LEAGUES, STATS } from '../../src/shared/catalog';

/**
 * The importers are exercised on small made-up files. The point is the guards:
 * what an importer must refuse, so that a wrong number cannot be published.
 */

const file = (text: string, retrieved = '2026-12-01'): SeasonFile => ({ url: 'https://github.com/example/file.csv', retrieved, text });

describe('NHL import', () => {
  const header = 'team_abbrev,player_id,position,goals,assists,points,game_id,season';
  const players = Array.from({ length: 45 }, (_, i) => 8470000 + i);

  function boxFile(games: number, tweak: (rows: string[]) => void = () => undefined): string {
    const rows: string[] = [];
    for (let g = 1; g <= games; g += 1) {
      const gameId = `202302${String(g).padStart(4, '0')}`;
      players.forEach((id, p) => {
        const goals = p % 3 === g % 3 ? 1 : 0;
        const assists = (p + g) % 2;
        const team = p === 0 && g > games / 2 ? 'CAR' : 'PIT';
        rows.push(`${team},${id},${p % 5 === 0 ? 'D' : 'C'},${goals},${assists},${goals + assists},${gameId},20232024`);
      });
      rows.push(`PIT,8479999,G,,,,${gameId},20232024`); // goalie row: no skater stats
    }
    // a playoff game that must not count
    rows.push(`PIT,${players[0]},D,5,5,10,2023030111,20232024`);
    tweak(rows);
    return `${header}\n${rows.join('\n')}\n`;
  }
  const rosters = `player_id,full_name\n${players.map((id, i) => `${id},Skater ${i}`).join('\n')}\n8479999,Some Goalie\n`;
  const spec: SeasonSpec = { id: 2024, label: '2023–24', overAfter: '2024-09-01', games: 6 };

  it('sums regular-season games only and records provenance on every fact', () => {
    const records = normalizeNhlSeason(spec, file(boxFile(6)), file(rosters));
    expect(records).toHaveLength(POOL_DEPTH.nhl.goals! + POOL_DEPTH.nhl.assists! + POOL_DEPTH.nhl.points!);
    const first = records.find((entry) => entry.playerId === '8470000' && entry.stat === 'points')!;
    // six regular-season games; the 10-point playoff game is ignored
    expect(first.value).toBeLessThanOrEqual(12);
    expect(first).toMatchObject({ league: 'nhl', season: 2024, seasonLabel: '2023–24', scope: 'regular', unit: 'points', role: 'D', player: 'Skater 0' });
    expect(first.teams).toEqual(['PIT', 'CAR']);
    expect(first.combined).toBe(true); // traded: one combined total
    for (const entry of records) {
      expect(factProblems(entry, { [SOURCES.nhl.id]: SOURCES.nhl })).toEqual([]);
      expect(entry.sourceUrl).toBe('https://github.com/example/file.csv');
      expect(entry.retrieved).toBe('2026-12-01');
    }
    expect(new Set(records.map(recordKey)).size).toBe(records.length);
  });

  it('rejects a season with a missing game instead of publishing short totals', () => {
    expect(() => normalizeNhlSeason(spec, file(boxFile(5)), file(rosters))).toThrow(/5 regular-season games, expected 6/);
  });

  it('rejects a season that is still being played on the retrieval date', () => {
    expect(() => normalizeNhlSeason({ ...spec, overAfter: '2027-04-20' }, file(boxFile(6)), file(rosters))).toThrow(/In-progress seasons are never imported/);
    expect(() => normalizeNhlSeason(spec, file(boxFile(6), '2024-09-01'), file(rosters))).toThrow(/In-progress/);
  });

  it('rejects rows from another season, broken point totals and unnamed players', () => {
    expect(() => normalizeNhlSeason(spec, file(boxFile(6, (rows) => rows.push('PIT,8470001,C,1,0,1,2022020001,20222023'))), file(rosters))).toThrow(/season 20222023/);
    expect(() => normalizeNhlSeason(spec, file(boxFile(6, (rows) => rows.push('PIT,8470001,C,1,1,3,2023020001,20232024'))), file(rosters))).toThrow(/points 3 != 1\+1/);
    expect(() => normalizeNhlSeason(spec, file(boxFile(6)), file('player_id,full_name\n'))).toThrow(/no name for player/);
  });
});

describe('NBA import', () => {
  const header = 'season,athlete_id,athlete_display_name,athlete_position_abbreviation,team_slug,team_display_name,category,stat_name,display_value,value';
  function rowsFor(id: number, name: string, team: string, points: number, position = 'PG'): string[] {
    return [
      `2024,${id},${name},${position},${team},${team},totals,points,${points},${points}.0`,
      `2024,${id},${name},${position},${team},${team},totals,assists,${Math.round(points / 4)},${Math.round(points / 4)}.0`,
      `2024,${id},${name},${position},${team},${team},totals,threePointFieldGoalsMade-threePointFieldGoalsAttempted,${Math.round(points / 10)}-${Math.round(points / 4)},`,
      `2024,${id},${name},${position},${team},${team},averages,avgPoints,25.1,25.1`,
    ];
  }
  const body = Array.from({ length: 45 }, (_, i) => rowsFor(100 + i, `Guard ${i}`, i === 3 ? '2023-24 Totals' : 'dallas-mavericks', 2400 - i * 20, i === 7 ? 'NA' : 'PG')).flat();
  const spec = SEASONS.nba.find((season) => season.id === 2024)!;

  it('reads season totals as published, takes made threes from the made-attempted pair, and flags combined totals', () => {
    const records = normalizeNbaSeason(spec, file(`${header}\n${body.join('\n')}\n`));
    const top = records.find((entry) => entry.stat === 'points' && entry.rank === 1)!;
    expect(top).toMatchObject({ playerId: '100', player: 'Guard 0', value: 2400, role: 'G', unit: 'points', seasonLabel: '2023–24' });
    expect(records.find((entry) => entry.stat === 'threes' && entry.playerId === '100')!.value).toBe(240);
    expect(records.find((entry) => entry.playerId === '103' && entry.stat === 'points')!.combined).toBe(true);
    expect(top.combined).toBeUndefined();
    // a single-team season names its team; a split season names none
    expect(top.teams).toEqual(['Dallas Mavericks']);
    expect(records.find((entry) => entry.playerId === '103' && entry.stat === 'points')!.teams).toBeUndefined();
    expect(records.find((entry) => entry.playerId === '107' && entry.stat === 'points')!.role).toBe('unknown');
  });

  it('rejects a team identifier it does not know', () => {
    const unknown = body.map((row) => row.replaceAll('dallas-mavericks', 'springfield-atoms'));
    expect(() => normalizeNbaSeason(spec, file(`${header}\n${unknown.join('\n')}\n`))).toThrow(/Unknown NBA team identifier/);
  });

  it('rejects a player with two totals for one stat, and totals that disagree with their display value', () => {
    const twice = [...body, ...rowsFor(100, 'Guard 0', 'utah-jazz', 900)];
    expect(() => normalizeNbaSeason(spec, file(`${header}\n${twice.join('\n')}\n`))).toThrow(/more than one points total/);
    const off = [...body.slice(1), '2024,100,Guard 0,PG,dallas-mavericks,dallas-mavericks,totals,points,2400,2399.0'];
    expect(() => normalizeNbaSeason(spec, file(`${header}\n${off.join('\n')}\n`))).toThrow(/disagree/);
    const half = [...body.slice(1), '2024,100,Guard 0,PG,dallas-mavericks,dallas-mavericks,totals,points,2400.5,2400.5'];
    expect(() => normalizeNbaSeason(spec, file(`${header}\n${half.join('\n')}\n`))).toThrow(/whole number/);
  });

  it('rejects a file with too few players for the pool', () => {
    expect(() => normalizeNbaSeason(spec, file(`${header}\n${body.slice(0, 40).join('\n')}\n`))).toThrow(/need 40/);
  });
});

describe('NFL import', () => {
  const header = 'player_id,player_display_name,position,season,season_type,recent_team,passing_yards,rushing_yards,receiving_tds';
  const rows = [
    ...Array.from({ length: 22 }, (_, i) => `00-00${String(10000 + i)},Passer ${i},QB,2024,REG,KC,${4900 - i * 90},${200 - i},0`),
    ...Array.from({ length: 26 }, (_, i) => `00-00${String(20000 + i)},Runner ${i},RB,2024,REG,SF,0,${2000 - i * 50},1`),
    ...Array.from({ length: 20 }, (_, i) => `00-00${String(30000 + i)},Catcher ${i},WR,2024,REG,LV,0,10,${17 - Math.floor(i / 2)}`),
    ...Array.from({ length: 8 }, (_, i) => `00-00${String(40000 + i)},Tight End ${i},TE,2024,REG,GB,0,0,${11 - i}`),
    ',,,2024,REG,DET,0,0,0', // team-level filler row without a player id
    '00-0050000,Scrambler,QB,2024,REG,BAL,3000,1900,0', // a quarterback's rushing yards never enter the running-back pool
  ];
  const spec = SEASONS.nfl.find((season) => season.id === 2024)!;

  it('keeps comparisons within a position and skips rows without a player', () => {
    const records = normalizeNflSeason(spec, file(`${header}\n${rows.join('\n')}\n`));
    const byStat = (stat: string) => records.filter((entry) => entry.stat === stat);
    expect(byStat('passing_yards').every((entry) => entry.role === 'QB')).toBe(true);
    expect(byStat('rushing_yards').every((entry) => entry.role === 'RB')).toBe(true);
    expect(byStat('receiving_tds').every((entry) => entry.role === 'WR' || entry.role === 'TE')).toBe(true);
    expect(byStat('rushing_yards').some((entry) => entry.player === 'Scrambler')).toBe(false);
    expect(byStat('passing_yards')).toHaveLength(POOL_DEPTH.nfl.passing_yards!);
    expect(byStat('passing_yards')[0]).toMatchObject({ player: 'Passer 0', value: 4900, rank: 1, unit: 'yards', seasonLabel: '2024', endTeam: 'KC' });
    // ties are cut the same way every time: by value, then by player id
    const again = normalizeNflSeason(spec, file(`${header}\n${[...rows].reverse().join('\n')}\n`));
    expect(again.map(recordKey)).toEqual(records.map(recordKey));
  });

  it('rejects postseason rows, duplicate players and two same-named players in one pool', () => {
    expect(() => normalizeNflSeason(spec, file(`${header}\n${rows.join('\n')}\n00-0060000,Extra,QB,2024,POST,KC,300,0,0\n`))).toThrow(/2024 POST row/);
    expect(() => normalizeNflSeason(spec, file(`${header}\n${rows.join('\n')}\n00-0060000,Extra,QB,2024,REG,XYZ,300,0,0\n`))).toThrow(/Unknown NFL team code/);
    expect(() => normalizeNflSeason(spec, file(`${header}\n${rows.join('\n')}\n${rows[0]}\n`))).toThrow(/appears twice/);
    const clash = rows.map((row, i) => (i === 1 ? row.replace('Passer 1', 'Passer 0') : row));
    expect(() => normalizeNflSeason(spec, file(`${header}\n${clash.join('\n')}\n`))).toThrow(/both named "Passer 0"/);
  });

  it('rejects the season in progress', () => {
    const current: SeasonSpec = { id: 2026, label: '2026', overAfter: '2027-02-01' };
    expect(() => normalizeNflSeason(current, file(`${header}\n${rows.join('\n').replaceAll(',2024,', ',2026,')}\n`))).toThrow(/In-progress/);
  });
});

describe('the facts checked into the repository', () => {
  const facts = loadFacts(contentPaths());

  it('reproduce every independent spot-check value', () => {
    const result = checkGolden(facts.records);
    expect(result.failures).toEqual([]);
    expect(result.checked).toBe(GOLDEN.length);
    for (const league of LEAGUES) expect(GOLDEN.filter((entry) => entry.league === league).length).toBeGreaterThanOrEqual(20);
  });

  it('catch a number that drifts from a known total', () => {
    const tampered = facts.records.map((entry) =>
      entry.league === 'nhl' && entry.season === 2024 && entry.stat === 'goals' && entry.player === 'Auston Matthews' ? { ...entry, value: 68 } : entry,
    );
    expect(checkGolden(tampered).failures).toEqual(['nhl 2024 Auston Matthews goals: expected 69, source has 68']);
  });

  it('have complete provenance on every record', () => {
    expect(facts.records.length).toBeGreaterThan(5000);
    for (const entry of facts.records) expect(factProblems(entry, facts.sources), recordKey(entry)).toEqual([]);
  });

  it('contain only seasons from the allowlist, all finished before the data was retrieved', () => {
    for (const league of LEAGUES) {
      const allowed = new Map(SEASONS[league].map((season) => [season.id, season]));
      const own = facts.records.filter((entry) => entry.league === league);
      expect(new Set(own.map((entry) => entry.season))).toEqual(new Set(allowed.keys()));
      for (const entry of own) {
        const spec = allowed.get(entry.season)!;
        expect(entry.retrieved > spec.overAfter, `${recordKey(entry)} retrieved ${entry.retrieved}`).toBe(true);
        expect(entry.seasonLabel).toBe(spec.label);
      }
      for (const stat of STATS[league]) {
        for (const season of allowed.keys()) {
          const pool = own.filter((entry) => entry.stat === stat.key && entry.season === season);
          expect(pool, `${league} ${stat.key} ${season}`).toHaveLength(POOL_DEPTH[league][stat.key]!);
          expect(new Set(pool.map((entry) => entry.player)).size).toBe(pool.length);
        }
      }
    }
  });
});
