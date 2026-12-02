import type { League } from '../../src/shared/catalog';
import type { FactRecord } from '../lib/facts';

/**
 * Well-known official season totals, written down independently of the
 * datasets. Every import must reproduce each of them exactly. A mismatch means
 * the source changed shape, a file is incomplete, or the parsing is wrong, and
 * the import stops instead of publishing a doubtful number.
 *
 * Season ids follow the sources: ending year for NHL and NBA (2024 = 2023–24),
 * season year for NFL.
 */
export interface GoldenValue {
  league: League;
  season: number;
  player: string;
  stat: string;
  value: number;
}

function rows(league: League, entries: Array<[number, string, string, number]>): GoldenValue[] {
  return entries.map(([season, player, stat, value]) => ({ league, season, player, stat, value }));
}

export const GOLDEN: GoldenValue[] = [
  ...rows('nhl', [
    [2012, 'Steven Stamkos', 'goals', 60],
    [2012, 'Evgeni Malkin', 'points', 109],
    [2013, 'Alex Ovechkin', 'goals', 32],
    [2013, 'Martin St. Louis', 'points', 60],
    [2014, 'Sidney Crosby', 'points', 104],
    [2015, 'Jamie Benn', 'points', 87],
    [2015, 'Alex Ovechkin', 'goals', 53],
    [2016, 'Patrick Kane', 'points', 106],
    [2017, 'Connor McDavid', 'points', 100],
    [2018, 'Connor McDavid', 'points', 108],
    [2019, 'Nikita Kucherov', 'points', 128],
    [2020, 'Leon Draisaitl', 'points', 110],
    [2021, 'Connor McDavid', 'points', 105],
    [2021, 'Auston Matthews', 'goals', 41],
    [2022, 'Auston Matthews', 'goals', 60],
    [2022, 'Connor McDavid', 'points', 123],
    [2023, 'Connor McDavid', 'goals', 64],
    [2023, 'Connor McDavid', 'points', 153],
    [2024, 'Auston Matthews', 'goals', 69],
    [2024, 'Nikita Kucherov', 'assists', 100],
    [2024, 'Nikita Kucherov', 'points', 144],
    [2025, 'Leon Draisaitl', 'goals', 52],
    [2025, 'Nikita Kucherov', 'points', 121],
  ]),
  ...rows('nba', [
    [2002, 'Paul Pierce', 'points', 2144],
    [2002, 'Andre Miller', 'assists', 882],
    [2003, 'Kobe Bryant', 'points', 2461],
    [2005, 'Steve Nash', 'assists', 861],
    [2006, 'Kobe Bryant', 'points', 2832],
    [2006, 'Ray Allen', 'threes', 269],
    [2008, 'Chris Paul', 'assists', 925],
    [2010, 'Kevin Durant', 'points', 2472],
    [2013, 'Stephen Curry', 'threes', 272],
    [2014, 'Kevin Durant', 'points', 2593],
    [2016, 'Stephen Curry', 'threes', 402],
    [2016, 'James Harden', 'points', 2376],
    [2017, 'Russell Westbrook', 'points', 2558],
    [2017, 'James Harden', 'assists', 907],
    [2019, 'James Harden', 'points', 2818],
    [2019, 'James Harden', 'threes', 378],
    [2021, 'Stephen Curry', 'points', 2015],
    [2021, 'Russell Westbrook', 'assists', 763],
    [2023, 'Klay Thompson', 'threes', 301],
    [2024, 'Luka Doncic', 'points', 2370],
    [2024, 'Tyrese Haliburton', 'assists', 752],
    [2025, 'Shai Gilgeous-Alexander', 'points', 2484],
    [2025, 'Trae Young', 'assists', 880],
  ]),
  ...rows('nfl', [
    [2011, 'Drew Brees', 'passing_yards', 5476],
    [2011, 'Maurice Jones-Drew', 'rushing_yards', 1606],
    [2011, 'Rob Gronkowski', 'receiving_tds', 17],
    [2012, 'Adrian Peterson', 'rushing_yards', 2097],
    [2013, 'Peyton Manning', 'passing_yards', 5477],
    [2013, 'Jimmy Graham', 'receiving_tds', 16],
    [2014, 'DeMarco Murray', 'rushing_yards', 1845],
    [2015, 'Doug Baldwin', 'receiving_tds', 14],
    [2016, 'Drew Brees', 'passing_yards', 5208],
    [2016, 'Ezekiel Elliott', 'rushing_yards', 1631],
    [2018, 'Patrick Mahomes', 'passing_yards', 5097],
    [2019, 'Jameis Winston', 'passing_yards', 5109],
    [2020, 'Derrick Henry', 'rushing_yards', 2027],
    [2020, 'Davante Adams', 'receiving_tds', 18],
    [2021, 'Tom Brady', 'passing_yards', 5316],
    [2021, 'Cooper Kupp', 'receiving_tds', 16],
    [2022, 'Patrick Mahomes', 'passing_yards', 5250],
    [2022, 'Josh Jacobs', 'rushing_yards', 1653],
    [2023, 'Christian McCaffrey', 'rushing_yards', 1459],
    [2024, 'Joe Burrow', 'passing_yards', 4918],
    [2024, 'Saquon Barkley', 'rushing_yards', 2005],
    [2024, "Ja'Marr Chase", 'receiving_tds', 17],
  ]),
];

export interface GoldenResult {
  checked: number;
  failures: string[];
}

/** Compare imported records with the golden list. Only seasons present in the records are checked. */
export function checkGolden(records: readonly FactRecord[], golden: readonly GoldenValue[] = GOLDEN): GoldenResult {
  const seasons = new Set(records.map((record) => `${record.league}|${record.season}`));
  const failures: string[] = [];
  let checked = 0;
  for (const expected of golden) {
    if (!seasons.has(`${expected.league}|${expected.season}`)) continue;
    checked += 1;
    const label = `${expected.league} ${expected.season} ${expected.player} ${expected.stat}`;
    const matches = records.filter(
      (record) =>
        record.league === expected.league &&
        record.season === expected.season &&
        record.stat === expected.stat &&
        record.player === expected.player,
    );
    if (matches.length !== 1) {
      failures.push(`${label}: expected ${expected.value}, found ${matches.length} matching records`);
    } else if ((matches[0] as FactRecord).value !== expected.value) {
      failures.push(`${label}: expected ${expected.value}, source has ${(matches[0] as FactRecord).value}`);
    }
  }
  return { checked, failures };
}
