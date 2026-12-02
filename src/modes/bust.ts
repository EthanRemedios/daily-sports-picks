import { factKey } from '../shared/keys';
import { BUST_PASSES, bestBust, dailyPick, type BustPuzzle, type BustSet, type StatCard } from '../shared/games';
import type { DayShown } from './daily';
import { TIERS, type Tier } from './tiers';

/**
 * Bust: a target and eight cards, each one player's season total. You see who
 * is on the card but not the number. Take it and the number is added to your
 * total; pass and it is gone. Get as close to the target as you can. Go over
 * and you bust.
 */
export type BustMove = 'take' | 'pass';

export interface BustGame {
  day: string;
  puzzle: BustPuzzle;
  /** One entry per card already dealt with, in order. */
  moves: BustMove[];
  /** True once the player has stopped. */
  stopped: boolean;
}

export interface BustSaved {
  moves: BustMove[];
  stopped: boolean;
}

export function bustPuzzle(set: BustSet, day: string, from: string, shown: DayShown): BustPuzzle {
  return dailyPick(set.puzzles, day, from, (puzzle) => puzzle.cards.some((card) => shown.facts.has(factKey(puzzle.league, puzzle.stat, 'regular', card.season, card.id))));
}

export function newBust(day: string, puzzle: BustPuzzle, saved: BustSaved | null = null): BustGame {
  const game: BustGame = { day, puzzle, moves: [], stopped: false };
  if (!saved || !Array.isArray(saved.moves)) return game;
  // Replay the saved moves through the rules, so a damaged save can never produce an impossible game.
  for (const move of saved.moves) {
    if (move === 'take') takeCard(game);
    else if (move === 'pass') passCard(game);
  }
  if (saved.stopped) stopBust(game);
  return game;
}

export function saveBust(game: BustGame): BustSaved {
  return { moves: [...game.moves], stopped: game.stopped };
}

export function bustTotal(game: BustGame): number {
  return game.moves.reduce((sum, move, at) => (move === 'take' ? sum + (game.puzzle.cards[at] as StatCard).value : sum), 0);
}

export function bustPassesLeft(game: BustGame): number {
  return BUST_PASSES - game.moves.filter((move) => move === 'pass').length;
}

export function isBust(game: BustGame): boolean {
  return bustTotal(game) > game.puzzle.target;
}

export function bustOver(game: BustGame): boolean {
  return game.stopped || isBust(game) || game.moves.length >= game.puzzle.cards.length;
}

/** The card on offer, or undefined when the game is over. */
export function bustCard(game: BustGame): StatCard | undefined {
  return bustOver(game) ? undefined : game.puzzle.cards[game.moves.length];
}

export function takeCard(game: BustGame): boolean {
  if (bustOver(game)) return false;
  game.moves.push('take');
  return true;
}

export function passCard(game: BustGame): boolean {
  if (bustOver(game) || bustPassesLeft(game) <= 0) return false;
  game.moves.push('pass');
  return true;
}

export function stopBust(game: BustGame): boolean {
  if (bustOver(game)) return false;
  game.stopped = true;
  return true;
}

/** The score: the total reached, or nothing after going over. */
export function bustScore(game: BustGame): number {
  return isBust(game) ? 0 : bustTotal(game);
}

/** One set of cards that reaches the best possible total, as indexes into the deck. */
export function bestLine(puzzle: BustPuzzle): number[] {
  const best = bestBust(puzzle);
  let found: number[] = [];
  const walk = (at: number, total: number, passed: number, taken: number[]): boolean => {
    if (total === best) {
      found = taken;
      return true;
    }
    if (at >= puzzle.cards.length) return false;
    const value = (puzzle.cards[at] as StatCard).value;
    if (total + value <= puzzle.target && walk(at + 1, total + value, passed, [...taken, at])) return true;
    return passed < BUST_PASSES && walk(at + 1, total, passed + 1, taken);
  };
  walk(0, 0, 0, []);
  return found;
}

/** How close the finish was, as a title. Going over is always the bottom rung. */
export function bustTier(game: BustGame): Tier {
  if (isBust(game)) return TIERS[0];
  const short = (game.puzzle.target - bustTotal(game)) / game.puzzle.target;
  let rung = 1;
  for (const step of [0.2, 0.1, 0.05, 0.02]) if (short <= step) rung += 1;
  if (short > 0 && rung === 5) rung = 4;
  if (short === 0) rung = 5;
  return TIERS[Math.min(5, rung)] as Tier;
}
