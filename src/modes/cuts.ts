import { LEAGUES, type League } from '../shared/catalog';
import { boardKey, dailyPick, judgeCut, type CutsBoard, type CutsOutcome, type CutsSet } from '../shared/games';
import type { DayShown } from './daily';
import { TIERS, type Tier } from './tiers';

/**
 * Deep Cuts: three season leaderboards a day, one per league. Name anyone on
 * the board. The lower he finished, the more it is worth, so the obvious name
 * is the cheap one. One answer per board.
 */
export const CUTS_BEST = 300;

export interface CutsGame {
  day: string;
  /** One board per league, in league order. */
  boards: CutsBoard[];
  /** Per board already answered: the chosen name (an index into that league's names), or null for a pass. */
  picks: Array<number | null>;
  /** True while the board just answered is being shown. */
  revealed: boolean;
}

/** What is kept between visits. */
export interface CutsSaved {
  picks: Array<number | null>;
  revealed: boolean;
}

/** The day's three boards. A board that would show a leaderboard the day's four rounds draw on steps aside. */
export function cutsBoards(set: CutsSet, day: string, from: string, shown: DayShown): CutsBoard[] {
  return LEAGUES.map((league: League) => {
    const list = set.order[league].map((at) => set.boards[at] as CutsBoard);
    return dailyPick(list, day, from, (board) => shown.boards.has(boardKey(board.league, board.stat, board.season)));
  });
}

export function newCuts(day: string, boards: CutsBoard[], saved: CutsSaved | null = null): CutsGame {
  const picks = saved && Array.isArray(saved.picks) ? saved.picks.slice(0, boards.length).map((pick) => (Number.isInteger(pick) ? (pick as number) : null)) : [];
  return { day, boards, picks, revealed: Boolean(saved?.revealed) && picks.length > 0 };
}

export function saveCuts(game: CutsGame): CutsSaved {
  return { picks: [...game.picks], revealed: game.revealed };
}

export function cutsOver(game: CutsGame): boolean {
  return game.picks.length >= game.boards.length && !game.revealed;
}

/** The board on screen: the one just answered while it is shown, otherwise the next one. */
export function cutsAt(game: CutsGame): number {
  return game.revealed ? game.picks.length - 1 : game.picks.length;
}

/** Answer the board on screen. Returns false, changing nothing, if it already has an answer. */
export function pickCut(game: CutsGame, name: number | null): boolean {
  if (game.revealed || game.picks.length >= game.boards.length) return false;
  game.picks.push(name);
  game.revealed = true;
  return true;
}

export function advanceCut(game: CutsGame): boolean {
  if (!game.revealed) return false;
  game.revealed = false;
  return true;
}

export type CutsResult = CutsOutcome | { kind: 'pass' };

export function cutsResult(game: CutsGame, at: number): CutsResult | null {
  const pick = game.picks[at];
  if (pick === undefined) return null;
  return pick === null ? { kind: 'pass' } : judgeCut(game.boards[at] as CutsBoard, pick);
}

export function cutsPoints(result: CutsResult | null): number {
  return result?.kind === 'board' ? result.row.points : 0;
}

export function cutsScore(game: CutsGame): number {
  return game.boards.reduce((sum, _, at) => sum + cutsPoints(cutsResult(game, at)), 0);
}

export function cutsTier(score: number): Tier {
  let rung = 0;
  for (const step of [10, 60, 120, 180, 250]) if (score >= step) rung += 1;
  return TIERS[rung] as Tier;
}
