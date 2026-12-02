import { SQUAD_SIZE, dailyPick, squadBoards, type SquadPuzzle, type SquadSet } from '../shared/games';
import { rngFor, shuffled } from '../shared/rng';
import type { DayShown } from './daily';
import { TIERS, type Tier } from './tiers';

/**
 * Squads: sixteen players, four hidden groups of four. Pick four you think
 * belong together. Four wrong guesses and the grid is over.
 */
export const SQUAD_MISTAKES = 4;

export interface SquadGame {
  day: string;
  puzzle: SquadPuzzle;
  /** Every name still on the grid, in the order shown. */
  tiles: string[];
  /** Groups found, by index into puzzle.groups, in the order they were found. */
  solved: number[];
  /** Every guess made, as the group each of its four names belongs to. For the share picture. */
  guesses: number[][];
  mistakes: number;
  /** Names currently picked. */
  picked: string[];
  /** Wrong guesses already made this visit, so the same four are not charged twice. */
  tried?: Set<string>;
}

export interface SquadSaved {
  tiles: string[];
  solved: number[];
  guesses: number[][];
  mistakes: number;
}

export function squadPuzzle(set: SquadSet, day: string, from: string, shown: DayShown): SquadPuzzle {
  return dailyPick(set.puzzles, day, from, (puzzle) => squadBoards(puzzle).some((key) => shown.boards.has(key)));
}

function groupOf(puzzle: SquadPuzzle, name: string): number {
  return puzzle.groups.findIndex((group) => group.members.includes(name));
}

export function newSquads(day: string, puzzle: SquadPuzzle, seed: string, saved: SquadSaved | null = null): SquadGame {
  const all = puzzle.groups.flatMap((group) => group.members);
  const fresh = shuffled([...all].sort(), rngFor(seed, 'squads', day));
  if (saved && Array.isArray(saved.tiles) && Array.isArray(saved.solved)) {
    const solved = saved.solved.filter((index) => Number.isInteger(index) && index >= 0 && index < puzzle.groups.length);
    const gone = new Set(solved.flatMap((index) => puzzle.groups[index]?.members ?? []));
    const left = all.filter((name) => !gone.has(name));
    // Keep the saved order where it still makes sense; anything odd falls back to the day's shuffle.
    const tiles = saved.tiles.filter((name) => left.includes(name));
    const valid = tiles.length === left.length && new Set(tiles).size === tiles.length;
    return {
      day,
      puzzle,
      tiles: valid ? tiles : fresh.filter((name) => !gone.has(name)),
      solved: [...new Set(solved)],
      guesses: Array.isArray(saved.guesses) ? saved.guesses.filter((guess) => Array.isArray(guess) && guess.length === SQUAD_SIZE) : [],
      mistakes: Math.max(0, Math.min(SQUAD_MISTAKES, Number.isInteger(saved.mistakes) ? saved.mistakes : 0)),
      picked: [],
    };
  }
  return { day, puzzle, tiles: fresh, solved: [], guesses: [], mistakes: 0, picked: [] };
}

export function saveSquads(game: SquadGame): SquadSaved {
  return { tiles: [...game.tiles], solved: [...game.solved], guesses: game.guesses.map((guess) => [...guess]), mistakes: game.mistakes };
}

export function squadsWon(game: SquadGame): boolean {
  return game.solved.length === game.puzzle.groups.length;
}

export function squadsOver(game: SquadGame): boolean {
  return squadsWon(game) || game.mistakes >= SQUAD_MISTAKES;
}

/** Pick or unpick a name. At most four can be picked at once. */
export function togglePick(game: SquadGame, name: string): boolean {
  if (squadsOver(game) || !game.tiles.includes(name)) return false;
  const at = game.picked.indexOf(name);
  if (at !== -1) game.picked.splice(at, 1);
  else if (game.picked.length < SQUAD_SIZE) game.picked.push(name);
  else return false;
  return true;
}

export function clearPicks(game: SquadGame): void {
  game.picked = [];
}

export function shuffleTiles(game: SquadGame, random: () => number = Math.random): void {
  game.tiles = shuffled(game.tiles, random);
}

export type SquadGuess =
  | { kind: 'solved'; group: number }
  /** Three of the four belong together. */
  | { kind: 'close' }
  | { kind: 'wrong' }
  /** The same four were already tried. */
  | { kind: 'repeat' }
  | { kind: 'ignored' };

/** Submit the four picked names. */
export function submitSquad(game: SquadGame): SquadGuess {
  if (squadsOver(game) || game.picked.length !== SQUAD_SIZE) return { kind: 'ignored' };
  const groups = game.picked.map((name) => groupOf(game.puzzle, name));
  const signature = [...groups].sort().join(',') + '|' + [...game.picked].sort().join('|');
  const tried = game.tried ?? (game.tried = new Set<string>());
  const first = groups[0] as number;
  if (groups.every((group) => group === first)) {
    game.guesses.push(groups);
    game.solved.push(first);
    game.tiles = game.tiles.filter((name) => !game.picked.includes(name));
    game.picked = [];
    return { kind: 'solved', group: first };
  }
  if (tried.has(signature)) return { kind: 'repeat' };
  tried.add(signature);
  game.guesses.push(groups);
  game.mistakes += 1;
  const most = Math.max(...game.puzzle.groups.map((_, index) => groups.filter((group) => group === index).length));
  if (game.mistakes >= SQUAD_MISTAKES) game.picked = [];
  return most === SQUAD_SIZE - 1 ? { kind: 'close' } : { kind: 'wrong' };
}

/** Groups not found, for the reveal after a loss. */
export function squadsMissed(game: SquadGame): number[] {
  return game.puzzle.groups.map((_, index) => index).filter((index) => !game.solved.includes(index));
}

/** 0 to 4: one point per group found, so a clean solve and a scrappy one both score four. */
export function squadsScore(game: SquadGame): number {
  return game.solved.length;
}

export function squadsTier(game: SquadGame): Tier {
  if (!squadsWon(game)) return TIERS[game.solved.length >= 2 ? 1 : 0] as Tier;
  return TIERS[Math.max(2, 5 - game.mistakes)] as Tier;
}
