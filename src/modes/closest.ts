import type { League } from '../shared/catalog';
import { factKey, subjectsOf } from '../shared/keys';
import type { Question, Subject } from '../shared/types';

/**
 * Closest Wins: a pass-the-phone party game. Everyone secretly guesses the
 * same number, one player's total in one season, and the nearest guess takes
 * the point. Every total comes from the published arcade pool.
 */
export const CLOSEST_MIN_PLAYERS = 2;
export const CLOSEST_MAX_PLAYERS = 6;
export const CLOSEST_ROUNDS = [3, 5, 7] as const;
export const CLOSEST_DEFAULT_ROUNDS = 5;
/** The nearest guess scores this. */
export const CLOSEST_POINT = 1;
/** A guess that is exactly right scores this instead. */
export const BULLSEYE_POINTS = 2;
/** Nothing in the game comes near this; anything above it is a slip of the finger. */
export const GUESS_LIMIT = 99_999;

export type ClosestScope = League | 'any';

export const CLOSEST_SCOPES: ReadonlyArray<{ id: ClosestScope; name: string }> = [
  { id: 'any', name: 'Anything' },
  { id: 'nhl', name: 'NHL' },
  { id: 'nba', name: 'NBA' },
  { id: 'nfl', name: 'NFL' },
];

/** One total to guess: a player, a stat, a season. */
export interface Prompt {
  /** The fact's canonical key, used to avoid asking the same thing twice in a sitting. */
  key: string;
  league: League;
  stat: string;
  seasonLabel: string;
  seasonNote?: string;
  subject: Subject;
  /** Key into the pool's sources. */
  source: string;
}

/** Every total in the pool, once each. Sorted, so the list never depends on file order. */
export function promptsFrom(questions: readonly Question[]): Prompt[] {
  const seen = new Map<string, Prompt>();
  for (const question of questions) {
    for (const subject of subjectsOf(question)) {
      const key = factKey(question.league, question.stat, question.scope, question.season, subject.id);
      if (seen.has(key)) continue;
      seen.set(key, {
        key,
        league: question.league,
        stat: question.stat,
        seasonLabel: question.seasonLabel,
        ...(question.seasonNote ? { seasonNote: question.seasonNote } : {}),
        subject,
        source: question.source,
      });
    }
  }
  return [...seen.values()].sort((x, y) => x.key.localeCompare(y.key));
}

/**
 * Choose the next total to guess. `used` holds the keys already asked this
 * sitting; they are avoided until everything in the category has come up.
 */
export function pickPrompt(prompts: readonly Prompt[], scope: ClosestScope, used: ReadonlySet<string>, random: () => number = Math.random): Prompt {
  const inScope = prompts.filter((prompt) => scope === 'any' || prompt.league === scope);
  if (inScope.length === 0) throw new Error('There is nothing to guess in that category.');
  const fresh = inScope.filter((prompt) => !used.has(prompt.key));
  const choices = fresh.length > 0 ? fresh : inScope;
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))] as Prompt;
}

/** "1,250", " 1250 " and "1 250" are all 1250. Anything that is not a whole number in range is null. */
export function parseGuess(text: string): number | null {
  const digits = text.replace(/[\s,]/g, '');
  if (!/^\d{1,6}$/.test(digits)) return null;
  const value = Number(digits);
  return value <= GUESS_LIMIT ? value : null;
}

export interface Verdict {
  /** How far each guess was from the real total, in seat order. */
  off: number[];
  /** Seats that were nearest. More than one when guesses were equally near. */
  winners: number[];
  /** What each winner scores this round. */
  points: number;
  /** Seats in order from nearest to farthest. Equal distances keep seat order. */
  order: number[];
}

/** Who was nearest. Equally near guesses all win; an exact guess is worth more. */
export function judgeGuesses(value: number, guesses: readonly number[]): Verdict {
  const off = guesses.map((guess) => Math.abs(guess - value));
  const best = Math.min(...off);
  const winners = off.flatMap((distance, seat) => (distance === best ? [seat] : []));
  const order = off.map((_, seat) => seat).sort((x, y) => (off[x] as number) - (off[y] as number) || x - y);
  return { off, winners, points: best === 0 ? BULLSEYE_POINTS : CLOSEST_POINT, order };
}

export interface ClosestGame {
  names: string[];
  rounds: number;
  scope: ClosestScope;
  /** The round being played, counting from 0. */
  round: number;
  prompt: Prompt;
  /** One entry per seat: the locked guess, or null while that seat has not guessed. */
  guesses: Array<number | null>;
  /** Seats in the order they guess this round. The first guesser moves round the table each round. */
  turns: number[];
  scores: number[];
  /** True once this round's guesses have been judged and added to the scores. */
  judged: boolean;
  /** Keys asked so far this sitting. */
  used: Set<string>;
}

function turnOrder(players: number, round: number): number[] {
  return Array.from({ length: players }, (_, i) => (i + round) % players);
}

export function newClosest(names: readonly string[], rounds: number, scope: ClosestScope, prompts: readonly Prompt[], used: Set<string>, random: () => number = Math.random): ClosestGame {
  if (names.length < CLOSEST_MIN_PLAYERS || names.length > CLOSEST_MAX_PLAYERS) throw new Error(`Play with ${CLOSEST_MIN_PLAYERS} to ${CLOSEST_MAX_PLAYERS} people.`);
  const prompt = pickPrompt(prompts, scope, used, random);
  used.add(prompt.key);
  return { names: [...names], rounds, scope, round: 0, prompt, guesses: names.map(() => null), turns: turnOrder(names.length, 0), scores: names.map(() => 0), judged: false, used };
}

/** The seat whose turn it is to guess, or null once everyone has. */
export function guesser(game: ClosestGame): number | null {
  return game.turns.find((seat) => game.guesses[seat] === null) ?? null;
}

/** Lock in the current guesser's number. Returns false, changing nothing, when no guess is due or the number is not valid. */
export function lockGuess(game: ClosestGame, value: number | null): boolean {
  const seat = guesser(game);
  if (seat === null || value === null || !Number.isInteger(value) || value < 0 || value > GUESS_LIMIT) return false;
  game.guesses[seat] = value;
  return true;
}

export function allIn(game: ClosestGame): boolean {
  return guesser(game) === null;
}

/** Judge the round and add its points. Does nothing until every guess is in, and nothing the second time. */
export function judgeRound(game: ClosestGame): Verdict | null {
  if (!allIn(game)) return null;
  const verdict = judgeGuesses(game.prompt.subject.value, game.guesses as number[]);
  if (!game.judged) {
    for (const seat of verdict.winners) game.scores[seat] = (game.scores[seat] as number) + verdict.points;
    game.judged = true;
  }
  return verdict;
}

export function lastRound(game: ClosestGame): boolean {
  return game.round + 1 >= game.rounds;
}

/** Deal the next round. Returns false when the round on the table is not finished, or was the last. */
export function nextRound(game: ClosestGame, prompts: readonly Prompt[], random: () => number = Math.random): boolean {
  if (!game.judged || lastRound(game)) return false;
  game.round += 1;
  game.prompt = pickPrompt(prompts, game.scope, game.used, random);
  game.used.add(game.prompt.key);
  game.guesses = game.names.map(() => null);
  game.turns = turnOrder(game.names.length, game.round);
  game.judged = false;
  return true;
}

/** Seats from the highest score down, with the place each holds. Equal scores share a place. */
export function standings(game: ClosestGame): Array<{ seat: number; score: number; place: number }> {
  const seats = game.scores.map((score, seat) => ({ seat, score })).sort((x, y) => y.score - x.score || x.seat - y.seat);
  return seats.map((entry) => ({ ...entry, place: 1 + seats.filter((other) => other.score > entry.score).length }));
}

/** The seats at the top once the last round is judged. */
export function champions(game: ClosestGame): number[] {
  const best = Math.max(...game.scores);
  return game.scores.flatMap((score, seat) => (score === best ? [seat] : []));
}
