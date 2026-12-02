import { dailyPick, type NameplateEntry, type NameplateSet } from '../shared/games';
import type { DayShown } from './daily';
import { TIERS, type Tier } from './tiers';

/**
 * Nameplate: spell the surname on the back of the jersey. After each guess
 * every letter is marked: right letter in the right place, right letter in
 * the wrong place, or not in the name. Each miss also opens a clue.
 */
export const NAMEPLATE_GUESSES = 6;

export type LetterMark = 'place' | 'name' | 'none';

export interface NameplateGame {
  day: string;
  entry: NameplateEntry;
  guesses: string[];
}

export interface NameplateSaved {
  guesses: string[];
}

export function nameplateEntry(set: NameplateSet, day: string, from: string, shown: DayShown): NameplateEntry {
  return dailyPick(set.entries, day, from, (entry) => shown.players[entry.league].has(entry.id));
}

export function newNameplate(day: string, entry: NameplateEntry, saved: NameplateSaved | null = null): NameplateGame {
  const game: NameplateGame = { day, entry, guesses: [] };
  for (const guess of saved && Array.isArray(saved.guesses) ? saved.guesses : []) if (typeof guess === 'string') guessPlate(game, guess);
  return game;
}

export function saveNameplate(game: NameplateGame): NameplateSaved {
  return { guesses: [...game.guesses] };
}

export function plateSolved(game: NameplateGame): boolean {
  return game.guesses.at(-1) === game.entry.answer;
}

export function plateOver(game: NameplateGame): boolean {
  return plateSolved(game) || game.guesses.length >= NAMEPLATE_GUESSES;
}

/**
 * Mark a guess against the answer. A letter that appears once in the name is
 * marked once: exact matches first, then the leftover letters from the left.
 */
export function markGuess(answer: string, guess: string): LetterMark[] {
  const marks: LetterMark[] = Array<LetterMark>(guess.length).fill('none');
  const spare = new Map<string, number>();
  for (let i = 0; i < answer.length; i += 1) {
    if (guess[i] === answer[i]) marks[i] = 'place';
    else spare.set(answer[i] as string, (spare.get(answer[i] as string) ?? 0) + 1);
  }
  for (let i = 0; i < guess.length; i += 1) {
    if (marks[i] === 'place') continue;
    const left = spare.get(guess[i] as string) ?? 0;
    if (left > 0) {
      marks[i] = 'name';
      spare.set(guess[i] as string, left - 1);
    }
  }
  return marks;
}

export type PlateGuess = 'solved' | 'miss' | 'lost' | 'short' | 'letters' | 'repeat' | 'ignored';

/** Enter a guess. Only whole guesses made of letters count; a repeat is not charged. */
export function guessPlate(game: NameplateGame, raw: string): PlateGuess {
  if (plateOver(game)) return 'ignored';
  const guess = raw.trim().toUpperCase();
  if (!/^[A-Z]*$/.test(guess)) return 'letters';
  if (guess.length !== game.entry.answer.length) return 'short';
  if (game.guesses.includes(guess)) return 'repeat';
  game.guesses.push(guess);
  if (guess === game.entry.answer) return 'solved';
  return game.guesses.length >= NAMEPLATE_GUESSES ? 'lost' : 'miss';
}

/** The best mark each letter has earned so far, for the on-screen keyboard. */
export function keyMarks(game: NameplateGame): Map<string, LetterMark> {
  const rank: Record<LetterMark, number> = { none: 0, name: 1, place: 2 };
  const out = new Map<string, LetterMark>();
  for (const guess of game.guesses) {
    markGuess(game.entry.answer, guess).forEach((mark, i) => {
      const letter = guess[i] as string;
      const seen = out.get(letter);
      if (!seen || rank[mark] > rank[seen]) out.set(letter, mark);
    });
  }
  return out;
}

/** Clues, in the order they open: one per miss. The league and the number of letters are given from the start. */
export const PLATE_CLUES = ['position', 'era', 'teams', 'best', 'first'] as const;
export type PlateClue = (typeof PLATE_CLUES)[number];

export function cluesOpen(game: NameplateGame): PlateClue[] {
  const misses = game.guesses.filter((guess) => guess !== game.entry.answer).length;
  return PLATE_CLUES.slice(0, Math.min(misses, PLATE_CLUES.length));
}

/** 0 to 6: more for fewer guesses, nothing for a miss. */
export function plateScore(game: NameplateGame): number {
  return plateSolved(game) ? NAMEPLATE_GUESSES + 1 - game.guesses.length : 0;
}

export function plateTier(game: NameplateGame): Tier {
  if (!plateSolved(game)) return TIERS[0];
  return TIERS[Math.max(1, Math.min(5, 7 - game.guesses.length))] as Tier;
}
