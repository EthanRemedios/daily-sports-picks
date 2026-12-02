/**
 * The fixed vocabulary of the game. Shared by the site (src/) and the content
 * tooling (scripts/), so a stat can never mean one thing in a question and
 * another thing on screen.
 */

export const LEAGUES = ['nhl', 'nba', 'nfl'] as const;
export type League = (typeof LEAGUES)[number];

export const ROUNDS = ['nhl', 'nba', 'nfl', 'mixed'] as const;
export type RoundId = (typeof ROUNDS)[number];

export const MECHANICS = ['more', 'line', 'closest'] as const;
export type Mechanic = (typeof MECHANICS)[number];

/** Every fact in the game is a regular-season total. */
export const SCOPE = 'regular' as const;
export type Scope = typeof SCOPE;

export const QUESTIONS_PER_ROUND = 5;
export const QUESTIONS_PER_DAY = ROUNDS.length * QUESTIONS_PER_ROUND;

export interface LeagueInfo {
  id: League;
  /** Short name used in copy and share text. */
  name: string;
  sport: string;
}

export const LEAGUE_INFO: Record<League, LeagueInfo> = {
  nhl: { id: 'nhl', name: 'NHL', sport: 'hockey' },
  nba: { id: 'nba', name: 'NBA', sport: 'basketball' },
  nfl: { id: 'nfl', name: 'NFL', sport: 'football' },
};

export const ROUND_NAME: Record<RoundId, string> = {
  nhl: 'NHL',
  nba: 'NBA',
  nfl: 'NFL',
  mixed: 'Mixed',
};

export interface StatInfo {
  /** Stat key, unique within its league. Part of every canonical question key. */
  key: string;
  /** Reads naturally after a number: "4,918 passing yards". */
  name: string;
  /** Unit for differences: "45 yards". */
  unit: string;
  /** Singular unit: "1 yard". */
  unitOne: string;
  /** One plain sentence for fans of another sport. Omitted when the stat explains itself. */
  explain?: string;
}

export const STATS: Record<League, readonly [StatInfo, StatInfo, StatInfo]> = {
  nhl: [
    { key: 'goals', name: 'goals', unit: 'goals', unitOne: 'goal' },
    {
      key: 'assists',
      name: 'assists',
      unit: 'assists',
      unitOne: 'assist',
      explain: 'In hockey, up to two players get an assist for setting up each goal.',
    },
    {
      key: 'points',
      name: 'points',
      unit: 'points',
      unitOne: 'point',
      explain: 'In hockey, points are goals plus assists.',
    },
  ],
  nba: [
    { key: 'points', name: 'points', unit: 'points', unitOne: 'point' },
    {
      key: 'assists',
      name: 'assists',
      unit: 'assists',
      unitOne: 'assist',
      explain: 'An assist is a pass that leads straight to a made basket.',
    },
    {
      key: 'threes',
      name: 'made threes',
      unit: 'threes',
      unitOne: 'three',
      explain: 'Made threes are three-point shots that went in.',
    },
  ],
  nfl: [
    {
      key: 'passing_yards',
      name: 'passing yards',
      unit: 'yards',
      unitOne: 'yard',
      explain: 'Passing yards are the yards gained on a quarterback’s completed throws.',
    },
    {
      key: 'rushing_yards',
      name: 'rushing yards',
      unit: 'yards',
      unitOne: 'yard',
      explain: 'Rushing yards are the yards gained running with the ball.',
    },
    {
      key: 'receiving_tds',
      name: 'receiving touchdowns',
      unit: 'touchdowns',
      unitOne: 'touchdown',
      explain: 'A receiving touchdown is scored by catching a pass.',
    },
  ],
};

/**
 * Who a place in a stat is counted among. NFL rushing and receiving totals are
 * kept within the position, so a rank there is a rank among those players.
 */
export function rankedAmong(league: League, stat: string): string {
  if (league === 'nfl' && stat === 'rushing_yards') return 'among running backs';
  if (league === 'nfl' && stat === 'receiving_tds') return 'among wide receivers and tight ends';
  return `in the ${LEAGUE_INFO[league].name}`;
}

/** What to call the players a stat's leaders are drawn from. */
export function leaderNoun(league: League, stat: string): { one: string; many: string } {
  if (league === 'nfl' && stat === 'passing_yards') return { one: 'quarterback', many: 'quarterbacks' };
  if (league === 'nfl' && stat === 'rushing_yards') return { one: 'running back', many: 'running backs' };
  if (league === 'nfl' && stat === 'receiving_tds') return { one: 'receiver', many: 'receivers' };
  return { one: 'player', many: 'players' };
}

export function isLeague(value: unknown): value is League {
  return typeof value === 'string' && (LEAGUES as readonly string[]).includes(value);
}

export function isRoundId(value: unknown): value is RoundId {
  return typeof value === 'string' && (ROUNDS as readonly string[]).includes(value);
}

export function statInfo(league: League, key: string): StatInfo {
  const info = STATS[league].find((stat) => stat.key === key);
  if (!info) throw new Error(`Unknown stat "${key}" for league "${league}"`);
  return info;
}

/** "2023–24 NHL regular season", or "2012–13 NHL regular season (48 games per team)" */
export function seasonContext(league: League, seasonLabel: string, seasonNote?: string): string {
  const base = `${seasonLabel} ${LEAGUE_INFO[league].name} regular season`;
  return seasonNote ? `${base} (${seasonNote})` : base;
}
