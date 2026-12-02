import { factKey } from '../shared/keys';
import { RANK_CARDS, dailyPick, type RankPuzzle, type RankSet, type StatCard } from '../shared/games';
import type { DayShown } from './daily';

/**
 * Blind Rank: five season totals, dealt one at a time. Put each in a slot
 * from first (the most) to fifth before you see the next one. A card stays
 * where you put it.
 */
export interface RankGame {
  day: string;
  puzzle: RankPuzzle;
  /** Slot by slot, first to fifth: the index of the card put there, or null while empty. */
  slots: Array<number | null>;
}

export interface RankSaved {
  slots: Array<number | null>;
}

export function rankPuzzle(set: RankSet, day: string, from: string, shown: DayShown): RankPuzzle {
  return dailyPick(set.puzzles, day, from, (puzzle) => puzzle.cards.some((card) => shown.facts.has(factKey(puzzle.league, puzzle.stat, 'regular', card.season, card.id))));
}

export function newRank(day: string, puzzle: RankPuzzle, saved: RankSaved | null = null): RankGame {
  const empty = Array<number | null>(RANK_CARDS).fill(null);
  if (!saved || !Array.isArray(saved.slots) || saved.slots.length !== RANK_CARDS) return { day, puzzle, slots: empty };
  const placed = saved.slots.filter((slot): slot is number => Number.isInteger(slot));
  // Cards are dealt in order, so a saved game is only usable if it holds exactly the first few cards, once each.
  const usable = placed.every((card) => card >= 0 && card < placed.length) && new Set(placed).size === placed.length;
  return { day, puzzle, slots: usable ? saved.slots.map((slot) => (Number.isInteger(slot) ? (slot as number) : null)) : empty };
}

export function saveRank(game: RankGame): RankSaved {
  return { slots: [...game.slots] };
}

/** How many cards have been placed; also the index of the card on offer. */
export function rankPlaced(game: RankGame): number {
  return game.slots.filter((slot) => slot !== null).length;
}

export function rankOver(game: RankGame): boolean {
  return rankPlaced(game) >= game.puzzle.cards.length;
}

export function rankCard(game: RankGame): StatCard | undefined {
  return rankOver(game) ? undefined : game.puzzle.cards[rankPlaced(game)];
}

/** Put the card on offer into a slot (0 = first). Returns false if the slot is taken or the game is over. */
export function placeRank(game: RankGame, slot: number): boolean {
  if (rankOver(game) || slot < 0 || slot >= game.slots.length || game.slots[slot] !== null) return false;
  game.slots[slot] = rankPlaced(game);
  return true;
}

/** The cards from the largest total to the smallest. */
export function rankAnswer(puzzle: RankPuzzle): number[] {
  return puzzle.cards.map((_, index) => index).sort((x, y) => (puzzle.cards[y] as StatCard).value - (puzzle.cards[x] as StatCard).value);
}

/** Slot by slot: is the right card there? Only meaningful once every card is placed. */
export function rankResults(game: RankGame): boolean[] {
  const answer = rankAnswer(game.puzzle);
  return game.slots.map((card, slot) => card !== null && card === answer[slot]);
}

export function rankScore(game: RankGame): number {
  return rankResults(game).filter(Boolean).length;
}
