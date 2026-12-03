import { rngFor, shuffled } from './rng';

/**
 * Big Board: a party game on one phone. Four categories across, rows worth
 * 100 to 300 (or 500). A team picks a square, the host reads the question
 * out, shows the answer, and taps who got it.
 */
export const GRID_CATEGORIES = 4;
export const GRID_ROWS = [3, 5] as const;
export type GridRows = (typeof GRID_ROWS)[number];

export interface GridQuestion {
  id: string;
  category: string;
  /** 1 (easiest) to 5. */
  level: 1 | 2 | 3 | 4 | 5;
  ask: string;
  answer: string;
  /** One more line shown with the answer. */
  detail?: string;
}

export interface GridBank {
  v: 1;
  id: string;
  sources: Record<string, { name: string; url: string; license: string }>;
  categories: Array<{ id: string; name: string; blurb: string }>;
  questions: GridQuestion[];
}

/** Which question levels each row of a board draws on, top row first. */
export function rowLevels(rows: GridRows): Array<GridQuestion['level']> {
  return rows === 3 ? [1, 3, 5] : [1, 2, 3, 4, 5];
}

export function rowValue(row: number): number {
  return (row + 1) * 100;
}

export interface Board {
  categories: Array<{ id: string; name: string }>;
  /** cells[row][column]: a question id. */
  cells: string[][];
}

/** A fresh board: four categories that can fill every row, one question per square, none twice. */
export function dealBoard(bank: GridBank, rows: GridRows, seed: string): Board {
  const rng = rngFor(seed, bank.id, 'board');
  const levels = rowLevels(rows);
  const byCell = (category: string, level: number): GridQuestion[] => bank.questions.filter((question) => question.category === category && question.level === level);
  const usable = bank.categories.filter((category) => levels.every((level) => byCell(category.id, level).length > 0));
  const chosen = shuffled(usable, rng).slice(0, GRID_CATEGORIES);
  const cells = levels.map((level) => chosen.map((category) => (shuffled(byCell(category.id, level), rng)[0] as GridQuestion).id));
  return { categories: chosen.map(({ id, name }) => ({ id, name })), cells };
}

export interface GridTeam {
  name: string;
  score: number;
}

export interface GridGame {
  rows: GridRows;
  teams: GridTeam[];
  board: Board;
  /** "row:column" of each square played, and who took it (-1: nobody). */
  played: Record<string, number>;
  /** The square open now, or null on the board. */
  open: { row: number; column: number; shown: boolean } | null;
}

export function newGrid(bank: GridBank, rows: GridRows, teams: string[], seed: string): GridGame {
  return { rows, teams: teams.map((name) => ({ name, score: 0 })), board: dealBoard(bank, rows, seed), played: {}, open: null };
}

export function openSquare(game: GridGame, row: number, column: number): boolean {
  if (game.open || game.played[`${row}:${column}`] !== undefined || !game.board.cells[row]?.[column]) return false;
  game.open = { row, column, shown: false };
  return true;
}

export function showAnswer(game: GridGame): void {
  if (game.open) game.open.shown = true;
}

/** Award the open square to a team, or to nobody (-1). */
export function award(game: GridGame, team: number): boolean {
  if (!game.open || !game.open.shown) return false;
  const { row, column } = game.open;
  if (team >= 0) {
    const winner = game.teams[team];
    if (!winner) return false;
    winner.score += rowValue(row);
  }
  game.played[`${row}:${column}`] = team;
  game.open = null;
  return true;
}

export function gridOver(game: GridGame): boolean {
  return Object.keys(game.played).length >= game.board.cells.length * game.board.categories.length;
}

/** The teams in the lead (more than one on a tie). */
export function leaders(game: GridGame): number[] {
  const best = Math.max(...game.teams.map((team) => team.score));
  return game.teams.flatMap((team, i) => (team.score === best ? [i] : []));
}
