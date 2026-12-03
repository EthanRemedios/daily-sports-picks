/**
 * npm run content:people [-- --offline]
 *
 * Builds content/people/<league>.json: for every player in the fact pool, each
 * regular season's full line (games, and the three or four numbers that matter
 * for his position) and what the open sources say about him off the field:
 *
 *   NHL  birthplace          TidyTuesday 2024-01-09 (NHL API player data)
 *   NBA  school before the NBA, for every season 2002–26   SportsDataverse nba_stats_rosters
 *        birthplace, for players on a 2024–25 or 2025–26 roster   SportsDataverse espn_nba_rosters
 *   NFL  college and draft   nflverse players
 *
 * Every number comes from the same season files as content/facts, and a test
 * checks that each line agrees with every fact record for that player and
 * season. Nothing is written by hand. Anything the sources disagree on, or a
 * name that could be two people, is left out rather than guessed.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEAGUES, isLeague, type League } from '../src/shared/catalog';
import type { LineKind, PeopleFile, Person, PersonSeason } from '../src/shared/people';
import { SEASONS, SOURCE_FILES, type SeasonSpec } from './import/config';
import { fetchCached, inBatches, type CachedFile, type DownloadOptions } from './import/download';
import { readCsv, wholeNumber } from './lib/csv';
import { factsFile, type FactsFile } from './lib/facts';
import { REPO_ROOT, contentPaths, readJson, writeText } from './lib/paths';
import { nbaTeamName, nflTeamName, nhlTeamName } from './lib/teams';

const SDV = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download';
export const BIO_FILES = {
  nhlBirths: 'https://raw.githubusercontent.com/rfordatascience/tidytuesday/main/data/2024/2024-01-09/nhl_player_births.csv',
  nbaSchools: (season: number) => `${SDV}/nba_stats_rosters/rosters_${season}.csv`,
  nbaBirthplaces: (season: number) => `${SDV}/espn_nba_rosters/rosters_${season}.csv`,
  nflPlayers: 'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv',
};

const BIO_SOURCES = {
  nhlBirths: { name: 'TidyTuesday 2024-01-09: NHL player births (from the NHL API)', license: 'CC0 1.0' },
  nbaSchools: { name: 'SportsDataverse nba_stats_rosters', license: 'CC BY 4.0' },
  nbaBirthplaces: { name: 'SportsDataverse espn_nba_rosters', license: 'CC BY 4.0' },
  nflPlayers: { name: 'nflverse players', license: 'CC BY 4.0' },
  nhlBox: { name: 'fastRhockey NHL player box scores', license: 'MIT' },
  nbaStats: { name: 'hoopR NBA player season stats', license: 'CC BY 4.0' },
  nflStats: { name: 'nflverse player stats', license: 'CC BY 4.0' },
} as const;

const COUNTRIES: Record<string, string> = {
  CAN: 'Canada', USA: 'United States', SWE: 'Sweden', FIN: 'Finland', RUS: 'Russia', CZE: 'Czechia', SVK: 'Slovakia',
  CHE: 'Switzerland', DEU: 'Germany', DNK: 'Denmark', AUT: 'Austria', NOR: 'Norway', LVA: 'Latvia', SVN: 'Slovenia',
  FRA: 'France', BLR: 'Belarus', UKR: 'Ukraine', GBR: 'United Kingdom', KAZ: 'Kazakhstan', LTU: 'Lithuania', NLD: 'Netherlands',
  AUS: 'Australia', ITA: 'Italy', POL: 'Poland', HRV: 'Croatia', BRA: 'Brazil', JPN: 'Japan', KOR: 'South Korea', NGA: 'Nigeria',
  JAM: 'Jamaica', HUN: 'Hungary', EST: 'Estonia', ZAF: 'South Africa', BHS: 'Bahamas', TWN: 'Taiwan', CHN: 'China',
  BRN: 'Brunei', VEN: 'Venezuela', SRB: 'Serbia', BEL: 'Belgium', MEX: 'Mexico', IRL: 'Ireland', ISR: 'Israel', TZA: 'Tanzania',
  GRC: 'Greece', ESP: 'Spain', THA: 'Thailand', LBN: 'Lebanon', SCO: 'Scotland', ENG: 'England', NIR: 'Northern Ireland',
  WLS: 'Wales', PRY: 'Paraguay', HTI: 'Haiti', ARG: 'Argentina', PHL: 'Philippines', KEN: 'Kenya', BGR: 'Bulgaria',
  ROU: 'Romania', GHA: 'Ghana', IDN: 'Indonesia', IND: 'India', EGY: 'Egypt',
};

const NHL_POSITIONS: Record<string, string> = { C: 'Center', L: 'Left wing', R: 'Right wing', D: 'Defenseman' };
const NBA_POSITIONS: Record<string, string> = {
  PG: 'Point guard', SG: 'Shooting guard', G: 'Guard', SF: 'Small forward', PF: 'Power forward', F: 'Forward', C: 'Center', GF: 'Guard-forward', FC: 'Forward-center',
};
const NFL_POSITIONS: Record<string, { name: string; kind: LineKind }> = {
  QB: { name: 'Quarterback', kind: 'qb' },
  RB: { name: 'Running back', kind: 'rb' },
  FB: { name: 'Fullback', kind: 'rb' },
  WR: { name: 'Wide receiver', kind: 'wr' },
  TE: { name: 'Tight end', kind: 'wr' },
};

/** "Jimmy Butler III" and "Jimmy Butler" are one key; so are "Luka Dončić" and "Luka Doncic". */
export function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '')
    .replace(/[^a-z]/g, '');
}

type Draft = { seasons: Map<number, PersonSeason>; positions: Map<string, number> };

function seasonOf(spec: SeasonSpec, teams: string[], line: Record<string, number>): PersonSeason {
  return { season: spec.id, seasonLabel: spec.label, ...(spec.note ? { seasonNote: spec.note } : {}), teams, line };
}

function tallyPosition(draft: Draft, position: string, weight = 1): void {
  if (position) draft.positions.set(position, (draft.positions.get(position) ?? 0) + weight);
}

function topPosition(draft: Draft): string {
  return [...draft.positions.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0] ?? '';
}

// ---------------------------------------------------------------- lines

function nhlLines(spec: SeasonSpec, text: string, ids: ReadonlySet<string>, out: Map<string, Draft>): void {
  const expected = `${spec.id - 1}${spec.id}`;
  const sums = new Map<string, { gp: number; goals: number; assists: number; points: number; teams: string[] }>();
  for (const row of readCsv(text)) {
    if (row.season !== expected) throw new Error(`nhl ${spec.label}: row for season ${row.season}`);
    if ((row.game_id ?? '').slice(4, 6) !== '02' || row.goals === '') continue;
    const id = row.player_id ?? '';
    if (!ids.has(id)) continue;
    const sum = sums.get(id) ?? { gp: 0, goals: 0, assists: 0, points: 0, teams: [] };
    sum.gp += 1;
    sum.goals += wholeNumber(row.goals ?? '', 'goals');
    sum.assists += wholeNumber(row.assists ?? '', 'assists');
    sum.points += wholeNumber(row.points ?? '', 'points');
    const team = nhlTeamName(row.team_abbrev ?? '');
    if (!sum.teams.includes(team)) sum.teams.push(team);
    sums.set(id, sum);
    const draft = out.get(id) ?? { seasons: new Map(), positions: new Map() };
    tallyPosition(draft, row.position ?? '');
    out.set(id, draft);
  }
  for (const [id, sum] of sums) {
    const { teams, ...line } = sum;
    out.get(id)!.seasons.set(spec.id, seasonOf(spec, teams, line));
  }
}

function nbaLines(spec: SeasonSpec, text: string, ids: ReadonlySet<string>, out: Map<string, Draft>): void {
  const rows = new Map<string, { line: Record<string, number>; teams: string[]; position: string }>();
  for (const row of readCsv(text)) {
    const id = row.athlete_id ?? '';
    if (!ids.has(id)) continue;
    if (row.season !== String(spec.id)) throw new Error(`nba ${spec.label}: row for season ${row.season}`);
    let entry = rows.get(id);
    if (!entry) {
      const slug = row.team_slug ?? '';
      const combined = /totals$/i.test(slug) || /totals$/i.test(row.team_display_name ?? '');
      entry = { line: {}, teams: combined ? [] : [nbaTeamName(slug)], position: row.athlete_position_abbreviation ?? '' };
      rows.set(id, entry);
    }
    const put = (key: string, value: number): void => {
      if (entry!.line[key] !== undefined && entry!.line[key] !== value) throw new Error(`nba ${spec.label}: two ${key} values for ${id}`);
      entry!.line[key] = value;
    };
    if (row.category === 'averages' && row.stat_name === 'gamesPlayed') put('gp', wholeNumber(row.display_value ?? '', 'games'));
    if (row.category !== 'totals') continue;
    if (row.stat_name === 'points') put('points', wholeNumber(row.display_value?.replace(/,/g, '') ?? '', 'points'));
    if (row.stat_name === 'totalRebounds') put('rebounds', wholeNumber(row.display_value?.replace(/,/g, '') ?? '', 'rebounds'));
    if (row.stat_name === 'assists') put('assists', wholeNumber(row.display_value?.replace(/,/g, '') ?? '', 'assists'));
    if (row.stat_name === 'threePointFieldGoalsMade-threePointFieldGoalsAttempted') {
      const pair = /^(\d+)-(\d+)$/.exec(row.display_value ?? '');
      if (!pair) throw new Error(`nba ${spec.label}: threes "${row.display_value}" for ${id}`);
      put('threes', Number(pair[1]));
    }
  }
  for (const [id, entry] of rows) {
    // A row without all five numbers is not a full season line; leave the season out.
    if (['gp', 'points', 'rebounds', 'assists', 'threes'].some((key) => entry.line[key] === undefined)) continue;
    const draft = out.get(id) ?? { seasons: new Map(), positions: new Map() };
    tallyPosition(draft, entry.position, entry.line.gp);
    draft.seasons.set(spec.id, seasonOf(spec, entry.teams, entry.line));
    out.set(id, draft);
  }
}

const NFL_COLUMNS: Record<string, string> = {
  gp: 'games', passYds: 'passing_yards', passTd: 'passing_tds', int: 'passing_interceptions', rushYds: 'rushing_yards',
  carries: 'carries', rushTd: 'rushing_tds', receptions: 'receptions', recYds: 'receiving_yards', recTd: 'receiving_tds', targets: 'targets',
};
const NFL_LINES: Record<LineKind, readonly string[]> = {
  qb: ['gp', 'passYds', 'passTd', 'int', 'rushYds'],
  rb: ['gp', 'carries', 'rushYds', 'rushTd', 'receptions'],
  wr: ['gp', 'receptions', 'recYds', 'recTd', 'targets'],
  nhl: [],
  nba: [],
};

function nflLines(spec: SeasonSpec, text: string, ids: ReadonlySet<string>, out: Map<string, Draft>): void {
  for (const row of readCsv(text)) {
    const id = row.player_id ?? '';
    if (!ids.has(id)) continue;
    if (row.season !== String(spec.id) || row.season_type !== 'REG') throw new Error(`nfl ${spec.label}: unexpected row`);
    const position = NFL_POSITIONS[row.position ?? ''];
    if (!position) continue;
    const line: Record<string, number> = {};
    for (const key of NFL_LINES[position.kind]) {
      const cell = row[NFL_COLUMNS[key] as string];
      if (cell === undefined) throw new Error(`nfl: column ${NFL_COLUMNS[key]} is missing`);
      line[key] = cell === '' || cell === 'NA' ? 0 : wholeNumber(cell, `${key} of ${id}`);
    }
    const draft = out.get(id) ?? { seasons: new Map(), positions: new Map() };
    tallyPosition(draft, row.position ?? '', line.gp);
    const team = row.recent_team ? [nflTeamName(row.recent_team)] : [];
    draft.seasons.set(spec.id, seasonOf(spec, team, line));
    out.set(id, draft);
  }
}

// ---------------------------------------------------------------- main

function argsOf(argv: string[]): { offline: boolean; leagues: League[] } {
  const leagues: League[] = [];
  let offline = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--offline') offline = true;
    else if (argv[i] === '--league') for (const one of (argv[(i += 1)] ?? '').split(',')) if (isLeague(one)) leagues.push(one);
    else throw new Error(`Unknown option: ${argv[i]}`);
  }
  return { offline, leagues: leagues.length > 0 ? leagues : [...LEAGUES] };
}

async function main(): Promise<void> {
  const args = argsOf(process.argv.slice(2));
  const paths = contentPaths();
  const options: DownloadOptions = { cacheDir: join(REPO_ROOT, '.cache', 'sources'), offline: args.offline, log: (line) => console.log(line) };
  const read = (file: CachedFile): string => readFileSync(file.path, 'utf8');

  for (const league of args.leagues) {
    const facts = readJson<FactsFile>(factsFile(paths, league));
    const names = new Map<string, string>();
    for (const record of [...facts.records].sort((x, y) => x.season - y.season)) names.set(record.playerId, record.player);
    const ids = new Set(names.keys());
    const drafts = new Map<string, Draft>();
    const sources: PeopleFile['sources'] = {};
    const note = (key: keyof typeof BIO_SOURCES, file: CachedFile): void => {
      sources[key] ??= { ...BIO_SOURCES[key], url: file.url, retrieved: file.retrieved };
    };

    // Season lines.
    await inBatches(SEASONS[league], 3, async (spec) => {
      if (league === 'nhl') {
        const file = await fetchCached(SOURCE_FILES.nhlPlayerBox(spec.id), options);
        note('nhlBox', file);
        nhlLines(spec, read(file), ids, drafts);
      } else if (league === 'nba') {
        const file = await fetchCached(SOURCE_FILES.nbaSeasonStats(spec.id), options);
        note('nbaStats', file);
        nbaLines(spec, read(file), ids, drafts);
      } else {
        const file = await fetchCached(SOURCE_FILES.nflSeasonStats(spec.id), options);
        note('nflStats', file);
        nflLines(spec, read(file), ids, drafts);
      }
    });

    // Off the field.
    const born = new Map<string, { born: string; country: string }>();
    const college = new Map<string, { college: string; highSchool: boolean }>();
    const drafted = new Map<string, Person['draft']>();
    if (league === 'nhl') {
      const file = await fetchCached(BIO_FILES.nhlBirths, options);
      note('nhlBirths', file);
      for (const row of readCsv(read(file))) {
        const id = row.player_id ?? '';
        if (!ids.has(id) || !row.birth_city || !row.birth_country) continue;
        const country = COUNTRIES[row.birth_country];
        if (!country) throw new Error(`nhl: unknown country code "${row.birth_country}" for ${id}; add it to COUNTRIES`);
        const region = (row.birth_country === 'CAN' || row.birth_country === 'USA') && row.birth_state_province && row.birth_state_province !== 'NA' ? `, ${row.birth_state_province}` : '';
        born.set(id, { born: `${row.birth_city}${region}, ${country}`, country });
      }
    }
    if (league === 'nba') {
      // The school a player came from, matched by name across every season's roster. A name that
      // maps to two schools, or to two players with different birthdays, is left out.
      const byName = new Map<string, Set<string>>();
      const birthdays = new Map<string, Set<string>>();
      await inBatches(SEASONS.nba, 3, async (spec) => {
        const file = await fetchCached(BIO_FILES.nbaSchools(spec.id), options);
        note('nbaSchools', file);
        for (const row of readCsv(read(file))) {
          const key = nameKey(row.player ?? '');
          if (!key || !row.school) continue;
          (byName.get(key) ?? byName.set(key, new Set()).get(key)!).add(row.school.trim());
          if (row.birth_date) (birthdays.get(key) ?? birthdays.set(key, new Set()).get(key)!).add(row.birth_date);
        }
      });
      for (const [id, name] of names) {
        const key = nameKey(name);
        const schools = byName.get(key);
        if (!schools || schools.size !== 1 || (birthdays.get(key)?.size ?? 0) > 1) continue;
        const school = [...schools][0] as string;
        college.set(id, { college: school, highSchool: /\b(HS|High School|Academy|Prep|Christian)\b/i.test(school) });
      }
      for (const season of [2025, 2026]) {
        const file = await fetchCached(BIO_FILES.nbaBirthplaces(season), options);
        note('nbaBirthplaces', file);
        for (const row of readCsv(read(file))) {
          const id = row.athlete_id ?? '';
          if (!ids.has(id) || !row.birth_place_city || !row.birth_place_country) continue;
          const country = row.birth_place_country === 'USA' ? 'United States' : row.birth_place_country;
          const region = row.birth_place_state && (country === 'United States' || country === 'Canada') ? `, ${row.birth_place_state}` : '';
          born.set(id, { born: `${row.birth_place_city}${region}, ${country}`, country });
        }
      }
    }
    if (league === 'nfl') {
      const file = await fetchCached(BIO_FILES.nflPlayers, options);
      note('nflPlayers', file);
      for (const row of readCsv(read(file))) {
        const id = row.gsis_id ?? '';
        if (!ids.has(id)) continue;
        if (row.college_name && row.college_name !== 'NA') college.set(id, { college: row.college_name, highSchool: false });
        const year = Number(row.draft_year);
        const round = Number(row.draft_round);
        const pick = Number(row.draft_pick);
        if (Number.isInteger(year) && year > 1980 && Number.isInteger(round) && round > 0 && Number.isInteger(pick) && pick > 0 && row.draft_team && row.draft_team !== 'NA') {
          drafted.set(id, { year, round, pick, team: nflTeamName(row.draft_team) });
        }
      }
    }

    const people: Person[] = [];
    for (const [id, name] of [...names.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
      const draft = drafts.get(id);
      if (!draft || draft.seasons.size === 0) continue;
      const code = topPosition(draft);
      // The NBA source lists a few players without a position: they stay, with no position clue.
      const position = league === 'nhl' ? NHL_POSITIONS[code] : league === 'nba' ? (NBA_POSITIONS[code] ?? '') : NFL_POSITIONS[code]?.name;
      if (position === undefined) continue;
      const kind: LineKind = league === 'nfl' ? (NFL_POSITIONS[code] as { kind: LineKind }).kind : league;
      const seasons = [...draft.seasons.values()].sort((x, y) => x.season - y.season);
      const school = college.get(id);
      const place = born.get(id);
      people.push({
        league,
        id,
        name,
        position,
        kind,
        ...(school ? { college: school.college, ...(school.highSchool ? { highSchool: true as const } : {}) } : {}),
        ...(place ? place : {}),
        ...(drafted.get(id) ? { draft: drafted.get(id) } : {}),
        seasons,
      });
    }
    const file: PeopleFile = { v: 1, league, sources, people };
    const out = join(paths.root, 'content', 'people', `${league}.json`);
    // One person per line: readable, and small diffs.
    writeText(out, `{\n  "v": 1,\n  "league": ${JSON.stringify(league)},\n  "sources": ${JSON.stringify(sources)},\n  "people": [\n${people.map((person) => `    ${JSON.stringify(person)}`).join(',\n')}\n  ]\n}\n`);
    const count = (test: (person: Person) => boolean): number => people.filter(test).length;
    console.log(
      `${league.toUpperCase()}: ${people.length} players, ${count((p) => Boolean(p.college))} with a school, ${count((p) => Boolean(p.born))} with a birthplace, ${count((p) => Boolean(p.draft))} with a draft. Wrote ${out.replace(`${REPO_ROOT}/`, '')}`,
    );
    void file;
  }
}

main().catch((error: unknown) => {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
