import { LEAGUE_INFO, STATS, statInfo, type League } from '../shared/catalog';
import { dayNumber } from '../shared/dates';
import type { MysteryLeague, MysteryPlayer } from '../shared/extras';
import { formatNumber } from '../shared/format';

/**
 * Mystery Player: name the player. You start with 100 points and spend them on
 * questions; a wrong guess costs points too. Every answer the game gives is
 * read from the player's recorded seasons.
 */
export const START_POINTS = 100;
export const WRONG_GUESS_COST = 10;
export const MAX_WRONG_GUESSES = 5;
/** Naming the player is always worth something, however many clues it took. */
export const SOLVED_FLOOR = 5;

export const CLUES = [
  { id: 'position', ask: 'What position?', cost: 10 },
  { id: 'era', ask: 'When did he play?', cost: 10 },
  { id: 'leads', ask: 'Did he lead the league?', cost: 15 },
  { id: 'best', ask: 'What was his best season?', cost: 20 },
  { id: 'teams', ask: 'Which teams?', cost: 20 },
  { id: 'initials', ask: 'What are his initials?', cost: 25 },
] as const;
export type ClueId = (typeof CLUES)[number]['id'];

export interface MysteryGame {
  league: League;
  day: string;
  practice: boolean;
  player: MysteryPlayer;
  asked: ClueId[];
  wrong: string[];
  status: 'playing' | 'solved' | 'lost';
}

/**
 * The day's player. The list is in a fixed shuffled order, so nobody repeats
 * until everyone has had a turn.
 *
 * `avoid` holds the players in that day's daily rounds. A mystery player's
 * clues quote his totals, so he must not also be the subject of a question the
 * same day. When the player whose turn it is appears there, the turn passes to
 * the player half a cycle away, then onward from him, and the fixed order
 * carries on unchanged the next day.
 */
export function dailyMystery(data: MysteryLeague, day: string, from: string, avoid: ReadonlySet<string> = new Set()): MysteryPlayer {
  const count = data.players.length;
  if (count === 0) throw new Error('No mystery players');
  const offset = (((dayNumber(day) - dayNumber(from)) % count) + count) % count;
  const turn = data.players[offset] as MysteryPlayer;
  if (!avoid.has(turn.id)) return turn;
  const half = Math.floor(count / 2);
  for (let step = 0; step < count; step += 1) {
    const stand = data.players[(offset + half + step) % count] as MysteryPlayer;
    if (!avoid.has(stand.id)) return stand;
  }
  return turn;
}

export function newMystery(league: League, day: string, player: MysteryPlayer, practice: boolean): MysteryGame {
  return { league, day, practice, player, asked: [], wrong: [], status: 'playing' };
}

/** What is kept of the day's game between visits. */
export interface MysterySaved {
  /** The player the game was about, so a saved game is never applied to someone else. */
  player: string;
  asked: string[];
  wrong: string[];
  status: string;
}

export function saveMystery(game: MysteryGame): MysterySaved {
  return { player: game.player.id, asked: [...game.asked], wrong: [...game.wrong], status: game.status };
}

/** Put a saved game back. Anything that does not fit is dropped rather than trusted. */
export function resumeMystery(game: MysteryGame, saved: MysterySaved | null): void {
  if (!saved || saved.player !== game.player.id || !Array.isArray(saved.asked) || !Array.isArray(saved.wrong)) return;
  for (const id of saved.asked) {
    const clue = CLUES.find((entry) => entry.id === id);
    if (clue && !game.asked.includes(clue.id)) game.asked.push(clue.id);
  }
  for (const name of saved.wrong) {
    if (typeof name === 'string' && name !== game.player.name && !game.wrong.includes(name) && game.wrong.length < MAX_WRONG_GUESSES) game.wrong.push(name);
  }
  if (saved.status === 'solved') game.status = 'solved';
  else if (saved.status === 'lost' || game.wrong.length >= MAX_WRONG_GUESSES) game.status = 'lost';
}

/** The id a league's mystery player is saved and counted under. */
export function mysteryRecord(league: League): string {
  return `mystery:${league}`;
}

export function pointsLeft(game: MysteryGame): number {
  const spent = game.asked.reduce((sum, id) => sum + (CLUES.find((clue) => clue.id === id)?.cost ?? 0), 0);
  return Math.max(0, START_POINTS - spent - game.wrong.length * WRONG_GUESS_COST);
}

/** The score once the game has ended. */
export function finalPoints(game: MysteryGame): number {
  return game.status === 'solved' ? Math.max(SOLVED_FLOOR, pointsLeft(game)) : 0;
}

/** Ask one of the questions. Returns false if it was already asked or the game is over. */
export function askClue(game: MysteryGame, id: ClueId): boolean {
  if (game.status !== 'playing' || game.asked.includes(id)) return false;
  game.asked.push(id);
  return true;
}

export type GuessResult = 'solved' | 'wrong' | 'lost' | 'repeat' | 'ignored';

export function guessPlayer(game: MysteryGame, id: string, name: string): GuessResult {
  if (game.status !== 'playing') return 'ignored';
  if (id === game.player.id) {
    game.status = 'solved';
    return 'solved';
  }
  if (game.wrong.includes(name)) return 'repeat';
  game.wrong.push(name);
  if (game.wrong.length >= MAX_WRONG_GUESSES) {
    game.status = 'lost';
    return 'lost';
  }
  return 'wrong';
}

export function giveUp(game: MysteryGame): void {
  if (game.status === 'playing') game.status = 'lost';
}

function list(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

function times(count: number): string {
  return count === 1 ? '1 time' : `${count} times`;
}

/** Which players a "led the league" claim compares against. NFL totals are kept per position. */
function leadScope(league: League, stat: string): string {
  if (league !== 'nfl' || stat === 'passing_yards') return 'the league';
  return stat === 'rushing_yards' ? 'all running backs' : 'all wide receivers and tight ends';
}

function nflStat(position: string): string {
  if (position === 'Quarterback') return 'passing_yards';
  return position === 'Running back' ? 'rushing_yards' : 'receiving_tds';
}

/** The game's answer to one question, built only from the recorded values. */
export function clueText(league: League, player: MysteryPlayer, id: ClueId): string {
  switch (id) {
    case 'position':
      return `${LEAGUE_INFO[league].name} ${player.position.toLowerCase()}.`;
    case 'era':
      return player.seasons === 1
        ? `He is among the leaders counted here in one season, ${player.first}.`
        : `He is among the leaders counted here in ${player.seasons} seasons, from ${player.first} to ${player.last}.`;
    case 'leads': {
      if (player.leads.length === 0) {
        const stats = league === 'nfl' ? [nflStat(player.position)] : STATS[league].map((stat) => stat.key);
        const names = stats.map((stat) => statInfo(league, stat).name);
        const scope = league === 'nfl' ? leadScope(league, stats[0] as string) : 'the league';
        return `No. In those seasons he never led ${scope} in ${names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]}.`;
      }
      const parts = player.leads.map((lead) => `${leadScope(league, lead.stat)} in ${statInfo(league, lead.stat).name} ${times(lead.times)}`);
      return `Yes. He led or tied for the lead of ${list(parts)}.`;
    }
    case 'best': {
      const line = player.best.line.map((entry) => `${formatNumber(entry.value)} ${statInfo(league, entry.stat).name}`);
      return `${player.best.season}: ${list(line)}.`;
    }
    case 'teams': {
      const teams = list(player.teams);
      if (player.teamsNote === 'season-end') return `At the end of those seasons: ${teams}.`;
      if (player.teamsNote === 'some-split') return `${teams}. At least one more season was split between teams.`;
      return `${teams}.`;
    }
    case 'initials':
      return player.initials;
  }
}

/** Lowercase, no accents, no punctuation: "Tim Stützle" and "tim stutzle" match. */
export function foldName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Names matching what has been typed: starts of words first, then anywhere in the name. */
export function searchNames<T extends { name: string }>(names: readonly T[], typed: string, limit = 6): T[] {
  const query = foldName(typed);
  if (query.length < 2) return [];
  const starts: T[] = [];
  const inside: T[] = [];
  for (const entry of names) {
    const folded = foldName(entry.name);
    if (folded.startsWith(query) || folded.split(' ').some((word) => word.startsWith(query))) starts.push(entry);
    else if (folded.includes(query)) inside.push(entry);
    if (starts.length >= limit) break;
  }
  return [...starts, ...inside].slice(0, limit);
}
