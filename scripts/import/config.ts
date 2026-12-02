import type { League } from '../../src/shared/catalog';
import type { SourceInfo } from '../lib/facts';

/**
 * Seasons are an explicit allowlist. A season is imported only when it is
 * listed here AND its regular season is over on the day the file is fetched.
 * To add a season: add one line, then run `npm run content:import`.
 */
export interface SeasonSpec {
  /** Season id as the source writes it: ending year for NHL and NBA, season year for NFL. */
  id: number;
  /** How the season is printed in questions. */
  label: string;
  /** The regular season is over once the UTC date is after this day. */
  overAfter: string;
  /** NHL only: regular-season games played league-wide. The import fails if the file has a different count. */
  games?: number;
  /** Printed beside the season when it was not a full-length schedule, so short seasons are never a trick. */
  note?: string;
}

function splitYearLabel(endYear: number): string {
  return `${endYear - 1}–${String(endYear).slice(2)}`;
}

/**
 * Past seasons use a late default cut-off (September 1) so the guard can never
 * pass early. For a brand-new season, pass the real date of the final
 * regular-season game as `overAfter`.
 */
function winterSeason(endYear: number, extra: Partial<SeasonSpec> = {}): SeasonSpec {
  return { id: endYear, label: splitYearLabel(endYear), overAfter: `${endYear}-09-01`, ...extra };
}

function nflSeason(year: number, extra: Partial<SeasonSpec> = {}): SeasonSpec {
  return { id: year, label: String(year), overAfter: `${year + 1}-02-01`, ...extra };
}

/**
 * NHL: 2011–12 onward. The dataset also has 2009–10 and 2010–11, but each of
 * those files is one regular-season game short (1,229 of 1,230), so totals
 * built from them could be wrong. They stay out until the source is complete.
 */
const NHL_SEASONS: SeasonSpec[] = [
  winterSeason(2012, { games: 1230 }),
  winterSeason(2013, { games: 720, note: '48 games per team' }), // lockout
  winterSeason(2014, { games: 1230 }),
  winterSeason(2015, { games: 1230 }),
  winterSeason(2016, { games: 1230 }),
  winterSeason(2017, { games: 1230 }),
  winterSeason(2018, { games: 1271 }), // 31 teams
  winterSeason(2019, { games: 1271 }),
  winterSeason(2020, { games: 1082, note: '68 to 71 games per team' }), // halted in March 2020
  winterSeason(2021, { games: 868, note: '56 games per team' }),
  winterSeason(2022, { games: 1312 }), // 32 teams
  winterSeason(2023, { games: 1312 }),
  winterSeason(2024, { games: 1312 }),
  winterSeason(2025, { games: 1312 }),
  winterSeason(2026, { games: 1312 }),
];

/**
 * NBA: 2001–02 onward, the range the dataset covers for the whole league.
 * Earlier files exist but list only some players.
 */
const NBA_SHORT_SEASONS: Record<number, string> = {
  2012: '66 games per team', // lockout
  2020: 'shortened season', // halted in March 2020, finished at a neutral site
  2021: '72 games per team',
};
const NBA_SEASONS: SeasonSpec[] = Array.from({ length: 2026 - 2002 + 1 }, (_, i) => {
  const endYear = 2002 + i;
  const note = NBA_SHORT_SEASONS[endYear];
  return winterSeason(endYear, note ? { note } : {});
});

/**
 * NFL: 2011 onward. Earlier files are rebuilt from older play-by-play and
 * differ from the official record in places (missing games in 1999–2000,
 * totals a few yards off through 2010).
 */
const NFL_SEASONS: SeasonSpec[] = Array.from({ length: 2025 - 2011 + 1 }, (_, i) => nflSeason(2011 + i));

export const SEASONS: Record<League, SeasonSpec[]> = {
  nhl: NHL_SEASONS,
  nba: NBA_SEASONS,
  nfl: NFL_SEASONS,
};

/** How many players to keep per league, season and stat, counted from the top. */
export const POOL_DEPTH: Record<League, Record<string, number>> = {
  nhl: { goals: 40, assists: 40, points: 40 },
  nba: { points: 40, assists: 30, threes: 30 },
  nfl: { passing_yards: 20, rushing_yards: 24, receiving_tds: 24 },
};

/** NFL comparisons stay within a position. */
export const NFL_POSITIONS: Record<string, readonly string[]> = {
  passing_yards: ['QB'],
  rushing_yards: ['RB'],
  receiving_tds: ['WR', 'TE'],
};

const SDV_RELEASES = 'https://github.com/sportsdataverse/sportsdataverse-data/releases';
const NFLVERSE_RELEASES = 'https://github.com/nflverse/nflverse-data/releases';

export const SOURCES: Record<League, SourceInfo> = {
  nhl: {
    id: 'fastrhockey-nhl-player-box',
    name: 'fastRhockey NHL player box scores',
    short: 'fastRhockey',
    publisher: 'SportsDataverse (fastRhockey-nhl-data)',
    upstream: 'NHL API game box scores',
    license: 'MIT',
    licenseUrl: 'https://github.com/sportsdataverse/fastRhockey-nhl-data/blob/main/LICENSE.md',
    page: `${SDV_RELEASES}/tag/nhl_player_boxscores`,
    derivation:
      'Season totals are the sum of each skater’s per-game rows for regular-season games (game ids with type 02). Full names come from the nhl_rosters release.',
  },
  nba: {
    id: 'hoopr-nba-player-season-stats',
    name: 'hoopR NBA player season stats',
    short: 'hoopR',
    publisher: 'SportsDataverse (hoopR-nba-data)',
    upstream: 'ESPN player season statistics',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    page: `${SDV_RELEASES}/tag/espn_nba_player_season_stats`,
    derivation:
      'Season totals are used as published. Made threes are the first number of the made-attempted pair. Players traded mid-season appear once, with their combined total.',
  },
  nfl: {
    id: 'nflverse-stats-player',
    name: 'nflverse player stats',
    short: 'nflverse',
    publisher: 'nflverse (nflverse-data)',
    upstream: 'NFL play-by-play via nflfastR',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    page: `${NFLVERSE_RELEASES}/tag/stats_player`,
    derivation:
      'Regular-season totals are used as published. Each player has one row per season, so traded players carry their combined total.',
  },
};

export const SOURCE_FILES = {
  nhlPlayerBox: (season: number) => `${SDV_RELEASES}/download/nhl_player_boxscores/player_box_${season}.csv`,
  nhlRosters: (season: number) => `${SDV_RELEASES}/download/nhl_rosters/rosters_${season}.csv`,
  nbaSeasonStats: (season: number) =>
    `${SDV_RELEASES}/download/espn_nba_player_season_stats/player_season_stats_${season}.csv`,
  nflSeasonStats: (season: number) => `${NFLVERSE_RELEASES}/download/stats_player/stats_player_reg_${season}.csv`,
};
