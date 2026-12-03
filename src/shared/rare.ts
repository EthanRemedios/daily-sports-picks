import type { League } from './catalog';

/**
 * Rare Finds: an open question with many right answers, and the rarer the one
 * you give, the more it is worth. Seven prompts a day, 25 seconds each. One
 * right answer per prompt; a wrong one just costs time.
 */
export const RARE_PROMPTS = 7;
export const RARE_SECONDS = 25;

export const RARITY = [
  { name: 'Common', points: 10 },
  { name: 'Uncommon', points: 25 },
  { name: 'Rare', points: 50 },
  { name: 'Deep cut', points: 100 },
] as const;
export type Rarity = 0 | 1 | 2 | 3;

export interface RarePrompt {
  /** Stable id, never reused for a different question. */
  id: string;
  league: League;
  text: string;
  /** Every right answer: [index into RareSet.names[league], rarity]. Most familiar first. */
  answers: Array<[number, Rarity]>;
}

export interface RareSet {
  v: 1;
  id: string;
  sources: Record<string, { name: string; url: string; license: string }>;
  names: Partial<Record<League, string[]>>;
  /** Seven prompts per day, in turn. */
  days: RarePrompt[][];
}

/** The rarity tier for a place in a list of right answers, most familiar first. */
export function rarityAt(place: number, count: number): Rarity {
  const share = (place + 0.5) / count;
  return share < 0.4 ? 0 : share < 0.7 ? 1 : share < 0.9 ? 2 : 3;
}

export interface RareAnswer {
  /** The name given, or null when time ran out. */
  name: number | null;
  rarity: Rarity | null;
}

export interface RareGame {
  day: string;
  prompts: RarePrompt[];
  answers: RareAnswer[];
  /** When the prompt on screen started, in ms since the epoch; null between prompts. */
  startedAt: number | null;
  /** Wrong names tried on the prompt on screen. */
  tried: number[];
}

export interface RareSaved {
  answers: RareAnswer[];
  startedAt: number | null;
  tried: number[];
}

export function newRare(day: string, prompts: RarePrompt[], saved: RareSaved | null = null): RareGame {
  const answers = Array.isArray(saved?.answers)
    ? saved.answers.slice(0, prompts.length).filter((entry) => entry && (entry.name === null || Number.isInteger(entry.name)))
    : [];
  return { day, prompts, answers, startedAt: typeof saved?.startedAt === 'number' ? saved.startedAt : null, tried: Array.isArray(saved?.tried) ? saved.tried.filter(Number.isInteger) : [] };
}

export function saveRare(game: RareGame): RareSaved {
  return { answers: game.answers, startedAt: game.startedAt, tried: game.tried };
}

export function rareOver(game: RareGame): boolean {
  return game.answers.length >= game.prompts.length;
}

export function rareCurrent(game: RareGame): RarePrompt | undefined {
  return game.prompts[game.answers.length];
}

/** Start the clock on the prompt on screen, once. */
export function startPrompt(game: RareGame, now: number): void {
  if (!rareOver(game) && game.startedAt === null) {
    game.startedAt = now;
    game.tried = [];
  }
}

export function timeLeft(game: RareGame, now: number): number {
  if (game.startedAt === null) return RARE_SECONDS * 1000;
  return Math.max(0, RARE_SECONDS * 1000 - (now - game.startedAt));
}

export type RareGuess = { kind: 'right'; rarity: Rarity } | { kind: 'wrong' } | { kind: 'repeat' } | { kind: 'late' } | { kind: 'ignored' };

export function guessRare(game: RareGame, name: number, now: number): RareGuess {
  const prompt = rareCurrent(game);
  if (!prompt || game.startedAt === null) return { kind: 'ignored' };
  if (timeLeft(game, now) <= 0) {
    timeUp(game, now);
    return { kind: 'late' };
  }
  if (game.tried.includes(name)) return { kind: 'repeat' };
  const hit = prompt.answers.find(([answer]) => answer === name);
  if (!hit) {
    game.tried.push(name);
    return { kind: 'wrong' };
  }
  game.answers.push({ name, rarity: hit[1] });
  game.startedAt = null;
  return { kind: 'right', rarity: hit[1] };
}

/** Close the prompt on screen when its clock has run out. Returns true when it did. */
export function timeUp(game: RareGame, now: number): boolean {
  if (rareOver(game) || game.startedAt === null || timeLeft(game, now) > 0) return false;
  game.answers.push({ name: null, rarity: null });
  game.startedAt = null;
  return true;
}

export function rarePoints(answer: RareAnswer | undefined): number {
  return answer?.rarity === null || answer?.rarity === undefined ? 0 : RARITY[answer.rarity].points;
}

export function rareScore(game: RareGame): number {
  return game.answers.reduce((sum, answer) => sum + rarePoints(answer), 0);
}

export const RARE_BEST = RARE_PROMPTS * RARITY[3].points;
