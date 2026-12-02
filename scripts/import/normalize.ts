import { SCOPE, STATS, type League } from '../../src/shared/catalog';
import { readCsv, wholeNumber } from '../lib/csv';
import type { FactRecord } from '../lib/facts';
import { nbaTeamName, nflTeamName, nhlTeamName } from '../lib/teams';
import { NFL_POSITIONS, POOL_DEPTH, SOURCES, type SeasonSpec } from './config';

/**
 * Each function reads one season of one league and returns the fact records
 * to keep. They never guess: a file that is incomplete, in the wrong season,
 * or shaped differently than expected is an error, not a partial import.
 */

export interface SeasonFile {
  url: string;
  retrieved: string;
  text: string;
}

/** Role for a player whose position the source does not state. */
export const UNKNOWN_ROLE = 'unknown';

interface Tally {
  playerId: string;
  player: string;
  role: string;
  values: Record<string, number>;
  teams?: string[];
  combined?: true;
  endTeam?: string;
}

function unitOf(league: League, stat: string): string {
  const info = STATS[league].find((entry) => entry.key === stat);
  if (!info) throw new Error(`Stat "${stat}" is not in the catalog for ${league}`);
  return info.unit;
}

/** Keep the top players for a stat. Ties are broken by player id so the cut is reproducible. */
function topRecords(
  league: League,
  spec: SeasonSpec,
  stat: string,
  tallies: readonly Tally[],
  file: SeasonFile,
): FactRecord[] {
  const depth = POOL_DEPTH[league][stat];
  if (!depth) throw new Error(`No pool depth configured for ${league} ${stat}`);
  const ranked = tallies
    .filter((tally) => Number.isInteger(tally.values[stat]))
    .sort((x, y) => (y.values[stat] as number) - (x.values[stat] as number) || x.playerId.localeCompare(y.playerId))
    .slice(0, depth);

  if (ranked.length < depth) {
    throw new Error(`${league} ${spec.label} ${stat}: found ${ranked.length} players, need ${depth}`);
  }

  const names = new Map<string, string>();
  for (const tally of ranked) {
    if (!tally.player) throw new Error(`${league} ${spec.label} ${stat}: the source has no name for player ${tally.playerId}`);
    const clash = names.get(tally.player);
    if (clash && clash !== tally.playerId) {
      throw new Error(
        `${league} ${spec.label} ${stat}: two different players are both named "${tally.player}" (${clash}, ${tally.playerId}). ` +
          'A question could not tell them apart. Remove one or give them distinct display names.',
      );
    }
    names.set(tally.player, tally.playerId);
  }

  return ranked.map((tally, i) => {
    const record: FactRecord = {
      league,
      season: spec.id,
      seasonLabel: spec.label,
      scope: SCOPE,
      stat,
      unit: unitOf(league, stat),
      playerId: tally.playerId,
      player: tally.player,
      role: tally.role,
      value: tally.values[stat] as number,
      rank: i + 1,
      source: SOURCES[league].id,
      sourceUrl: file.url,
      retrieved: file.retrieved,
    };
    if (spec.note) record.seasonNote = spec.note;
    if (tally.teams && tally.teams.length > 0) record.teams = tally.teams;
    if (tally.combined) record.combined = true;
    if (tally.endTeam) record.endTeam = tally.endTeam;
    return record;
  });
}

function assertSeasonOver(league: League, spec: SeasonSpec, file: SeasonFile): void {
  if (!(file.retrieved > spec.overAfter)) {
    throw new Error(
      `${league} ${spec.label}: file was retrieved on ${file.retrieved}, but the regular season is only treated as over after ${spec.overAfter}. ` +
        'In-progress seasons are never imported.',
    );
  }
}

// ---------------------------------------------------------------- NHL

const NHL_REGULAR = '02';

export function normalizeNhlSeason(spec: SeasonSpec, box: SeasonFile, rosters: SeasonFile): FactRecord[] {
  assertSeasonOver('nhl', spec, box);
  const expectedSeason = `${spec.id - 1}${spec.id}`;
  const tallies = new Map<string, Tally & { positions: Map<string, number> }>();
  const games = new Set<string>();

  for (const row of readCsv(box.text)) {
    const gameId = row.game_id ?? '';
    if (row.season !== expectedSeason) {
      throw new Error(`nhl ${spec.label}: found a row for season ${row.season} in ${box.url}`);
    }
    if (!/^\d{10}$/.test(gameId)) throw new Error(`nhl ${spec.label}: unexpected game id "${gameId}"`);
    if (gameId.slice(4, 6) !== NHL_REGULAR) continue; // playoffs and anything else
    games.add(gameId);
    if (row.goals === '') continue; // goalie rows carry no skater stats

    const playerId = row.player_id ?? '';
    if (!/^\d{7}$/.test(playerId)) throw new Error(`nhl ${spec.label}: unexpected player id "${playerId}"`);
    const goals = wholeNumber(row.goals ?? '', 'goals');
    const assists = wholeNumber(row.assists ?? '', 'assists');
    const points = wholeNumber(row.points ?? '', 'points');
    if (points !== goals + assists) {
      throw new Error(`nhl ${spec.label}: game ${gameId} player ${playerId} has points ${points} != ${goals}+${assists}`);
    }

    let tally = tallies.get(playerId);
    if (!tally) {
      tally = { playerId, player: '', role: '', values: { goals: 0, assists: 0, points: 0 }, teams: [], positions: new Map() };
      tallies.set(playerId, tally);
    }
    tally.values.goals = (tally.values.goals as number) + goals;
    tally.values.assists = (tally.values.assists as number) + assists;
    tally.values.points = (tally.values.points as number) + points;
    const team = row.team_abbrev ?? '';
    if (team && !tally.teams!.includes(team)) {
      nhlTeamName(team); // an unknown team code stops the import
      tally.teams!.push(team);
    }
    const position = row.position ?? '';
    tally.positions.set(position, (tally.positions.get(position) ?? 0) + 1);
  }

  if (spec.games === undefined) throw new Error(`nhl ${spec.label}: no expected game count configured`);
  if (games.size !== spec.games) {
    throw new Error(
      `nhl ${spec.label}: file has ${games.size} regular-season games, expected ${spec.games}. ` +
        'Totals summed from an incomplete file would be wrong, so this season is rejected.',
    );
  }

  const names = new Map<string, string>();
  for (const row of readCsv(rosters.text)) {
    if (row.player_id && row.full_name) names.set(row.player_id, row.full_name);
  }

  const list: Tally[] = [];
  for (const tally of tallies.values()) {
    const top = [...tally.positions.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
    const position = top ? top[0] : '';
    const role = position === 'D' ? 'D' : ['C', 'L', 'R'].includes(position) ? 'F' : '';
    list.push({
      playerId: tally.playerId,
      player: names.get(tally.playerId) ?? '',
      role,
      values: tally.values,
      teams: tally.teams,
      ...(tally.teams && tally.teams.length > 1 ? { combined: true as const } : {}),
    });
  }

  const records = STATS.nhl.flatMap((stat) => topRecords('nhl', spec, stat.key, list, box));
  for (const record of records) {
    if (!record.player) throw new Error(`nhl ${spec.label}: no roster name for player ${record.playerId}`);
    if (!record.role) throw new Error(`nhl ${spec.label}: no position for ${record.player}`);
  }
  return records;
}

// ---------------------------------------------------------------- NBA

const NBA_STAT_NAMES: Record<string, string> = {
  points: 'points',
  assists: 'assists',
  'threePointFieldGoalsMade-threePointFieldGoalsAttempted': 'threes',
};

const NBA_ROLES: Record<string, string> = {
  PG: 'G',
  SG: 'G',
  G: 'G',
  SF: 'F',
  PF: 'F',
  F: 'F',
  GF: 'F',
  C: 'C',
  FC: 'C',
};

export function normalizeNbaSeason(spec: SeasonSpec, file: SeasonFile): FactRecord[] {
  assertSeasonOver('nba', spec, file);
  const tallies = new Map<string, Tally>();

  for (const row of readCsv(file.text)) {
    if (row.category !== 'totals') continue;
    const stat = NBA_STAT_NAMES[row.stat_name ?? ''];
    if (!stat) continue;
    if (row.season !== String(spec.id)) {
      throw new Error(`nba ${spec.label}: found a row for season ${row.season} in ${file.url}`);
    }
    const playerId = row.athlete_id ?? '';
    if (!/^\d+$/.test(playerId)) throw new Error(`nba ${spec.label}: unexpected athlete id "${playerId}"`);

    let value: number;
    if (stat === 'threes') {
      const pair = /^(\d+)-(\d+)$/.exec(row.display_value ?? '');
      if (!pair) throw new Error(`nba ${spec.label}: unexpected made-attempted value "${row.display_value}" for ${playerId}`);
      value = Number(pair[1]);
      if (value > Number(pair[2])) throw new Error(`nba ${spec.label}: made exceeds attempted for ${playerId}`);
    } else {
      value = wholeNumber(row.value ?? '', `${stat} of ${playerId}`);
      if (String(value) !== (row.display_value ?? '').replace(/,/g, '')) {
        throw new Error(`nba ${spec.label}: value ${row.value} and display "${row.display_value}" disagree for ${playerId}`);
      }
    }

    let tally = tallies.get(playerId);
    if (!tally) {
      // The team identifier is reliable; the display name is not (it is an All-Star team for a few rows).
      const slug = row.team_slug ?? '';
      const combined = /totals$/i.test(slug) || /totals$/i.test(row.team_display_name ?? '');
      tally = {
        playerId,
        player: row.athlete_display_name ?? '',
        // A player the source lists without a position is kept, but is never paired in a comparison.
        role: NBA_ROLES[row.athlete_position_abbreviation ?? ''] ?? UNKNOWN_ROLE,
        values: {},
        ...(combined ? { combined: true as const } : { teams: [nbaTeamName(slug)] }),
      };
      tallies.set(playerId, tally);
    }
    if (tally.values[stat] !== undefined) {
      throw new Error(`nba ${spec.label}: player ${playerId} has more than one ${stat} total; cannot tell which is the season total`);
    }
    tally.values[stat] = value;
  }

  const list = [...tallies.values()];
  const records = STATS.nba.flatMap((stat) => topRecords('nba', spec, stat.key, list, file));
  for (const record of records) {
    if (!record.player) throw new Error(`nba ${spec.label}: no name for athlete ${record.playerId}`);
  }
  return records;
}

// ---------------------------------------------------------------- NFL

export function normalizeNflSeason(spec: SeasonSpec, file: SeasonFile): FactRecord[] {
  assertSeasonOver('nfl', spec, file);
  const tallies = new Map<string, Tally>();

  for (const row of readCsv(file.text)) {
    const playerId = row.player_id ?? '';
    if (!/^\d{2}-\d{7}$/.test(playerId)) continue; // team-level filler rows have no player id
    if (row.season !== String(spec.id) || row.season_type !== 'REG') {
      throw new Error(`nfl ${spec.label}: found a ${row.season} ${row.season_type} row in ${file.url}`);
    }
    if (tallies.has(playerId)) {
      throw new Error(`nfl ${spec.label}: player ${playerId} appears twice; expected one regular-season row per player`);
    }
    const values: Record<string, number> = {};
    for (const stat of STATS.nfl) {
      const cell = row[stat.key];
      if (cell === undefined) throw new Error(`nfl ${spec.label}: column ${stat.key} is missing`);
      if (cell !== '' && cell !== 'NA') values[stat.key] = wholeNumber(cell, `${stat.key} of ${playerId}`);
    }
    const endTeam = row.recent_team ?? '';
    if (endTeam) nflTeamName(endTeam); // an unknown franchise code stops the import
    tallies.set(playerId, {
      playerId,
      player: row.player_display_name ?? '',
      role: row.position ?? '',
      values,
      ...(endTeam ? { endTeam } : {}),
    });
  }

  const all = [...tallies.values()];
  const records = STATS.nfl.flatMap((stat) => {
    const positions = NFL_POSITIONS[stat.key];
    if (!positions) throw new Error(`nfl: no positions configured for ${stat.key}`);
    return topRecords(
      'nfl',
      spec,
      stat.key,
      all.filter((tally) => positions.includes(tally.role)),
      file,
    );
  });
  for (const record of records) {
    if (!record.player) throw new Error(`nfl ${spec.label}: no name for player ${record.playerId}`);
  }
  return records;
}
