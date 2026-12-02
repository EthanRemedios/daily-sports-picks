import { QUESTIONS_PER_ROUND, type League, type RoundId } from './catalog';
import { dayNumber } from './dates';
import { factKeysOf, subjectsOf } from './keys';
import { rngFor, shuffled } from './rng';
import type { Question } from './types';

/**
 * Themed packs. A pack is a rule that picks questions out of the arcade pool,
 * so it needs no data file of its own: the questions, their totals and their
 * sources are the ones already published and checked.
 *
 * Each pack is also one weekday's theme. On its day, five of its questions
 * are that day's special, the same five for everyone.
 */
export interface Pack {
  /** Used in links and in what is saved. Lowercase letters, digits and hyphens. */
  id: string;
  name: string;
  /** What it covers, for a card. */
  blurb: string;
  /** UTC weekday it is the day's special on: 0 for Sunday through 6 for Saturday. */
  weekday: number;
  /** The playing surface its screens are drawn on. */
  surface: RoundId;
  match(question: Question): boolean;
}

/** A pack is played in this many sets, each as long as a round. */
export const PACK_SETS = 6;
export const PACK_SET_SIZE = QUESTIONS_PER_ROUND;
export const SPECIAL_SIZE = QUESTIONS_PER_ROUND;

function stats(...pairs: ReadonlyArray<readonly [League, string]>): (question: Question) => boolean {
  return (question) => pairs.some(([league, stat]) => question.league === league && question.stat === stat);
}

/** Seasons are numbered by the year they ended in. */
export const THROWBACK_THROUGH = 2013;
export const NEW_SCHOOL_FROM = 2024;

export const PACKS: readonly Pack[] = [
  { id: 'football-sunday', name: 'Football Sunday', blurb: 'NFL rushing yards and receiving touchdowns', weekday: 0, surface: 'nfl', match: stats(['nfl', 'rushing_yards'], ['nfl', 'receiving_tds']) },
  { id: 'gunslingers', name: 'Gunslingers', blurb: 'NFL passing yards', weekday: 1, surface: 'nfl', match: stats(['nfl', 'passing_yards']) },
  { id: 'dime-time', name: 'Dime Time', blurb: 'NBA and NHL assists', weekday: 2, surface: 'nba', match: stats(['nba', 'assists'], ['nhl', 'assists']) },
  { id: 'snipers', name: 'Snipers', blurb: 'NHL goals and NBA made threes', weekday: 3, surface: 'nhl', match: stats(['nhl', 'goals'], ['nba', 'threes']) },
  { id: 'throwback', name: 'Throwback', blurb: `Seasons from ${THROWBACK_THROUGH} and earlier`, weekday: 4, surface: 'mixed', match: (question) => question.season <= THROWBACK_THROUGH },
  { id: 'new-school', name: 'New School', blurb: 'The newest seasons on file', weekday: 5, surface: 'mixed', match: (question) => question.season >= NEW_SCHOOL_FROM },
  { id: 'point-night', name: 'Point Night', blurb: 'NHL and NBA points', weekday: 6, surface: 'mixed', match: stats(['nhl', 'points'], ['nba', 'points']) },
];

export function packById(id: string | null | undefined): Pack | null {
  return PACKS.find((pack) => pack.id === id) ?? null;
}

/** 0 for Sunday through 6 for Saturday, by the UTC calendar. */
export function weekdayOf(day: string): number {
  // 1970-01-01 was a Thursday.
  return (((dayNumber(day) + 4) % 7) + 7) % 7;
}

/** The pack whose day it is. */
export function packForDay(day: string): Pack {
  const weekday = weekdayOf(day);
  return PACKS.find((pack) => pack.weekday === weekday) as Pack;
}

function inOrder(pool: readonly Question[], pack: Pack, seed: string): Question[] {
  // Sort first, so the order depends on the seed and the questions, never on file order.
  const matching = pool.filter((question) => pack.match(question)).sort((x, y) => x.id.localeCompare(y.id));
  return shuffled(matching, rngFor(seed, pack.id));
}

function playersOf(question: Question): string[] {
  return subjectsOf(question).map((subject) => subject.id);
}

/**
 * A pack's sets, in order: the same for everyone on a given version of the
 * pool. No player appears twice within a set. Fewer than PACK_SETS come back
 * only if the pool cannot fill them, which the content checks rule out for
 * anything published.
 */
export function packSets(pool: readonly Question[], poolId: string, pack: Pack): Question[][] {
  const queue = inOrder(pool, pack, `${poolId}|pack`);
  const sets: Question[][] = [];
  while (sets.length < PACK_SETS) {
    const set: Question[] = [];
    const players = new Set<string>();
    for (let i = 0; i < queue.length && set.length < PACK_SET_SIZE; ) {
      const question = queue[i] as Question;
      const ids = playersOf(question);
      if (ids.some((id) => players.has(id))) {
        i += 1;
        continue;
      }
      for (const id of ids) players.add(id);
      set.push(question);
      queue.splice(i, 1);
    }
    if (set.length < PACK_SET_SIZE) break;
    sets.push(set);
  }
  return sets;
}

/**
 * The day's special: five questions from the pack whose weekday it is. The
 * pack's questions are walked a week at a time, so a question does not come
 * back until the pack has been through. `exclude` holds the totals behind
 * that day's four rounds; nothing that would show one of them is used, and
 * no player appears twice.
 */
export function specialQuestions(pool: readonly Question[], poolId: string, day: string, exclude: ReadonlySet<string> = new Set()): { pack: Pack; questions: Question[] } {
  const pack = packForDay(day);
  const order = inOrder(pool, pack, `${poolId}|special`);
  const questions: Question[] = [];
  if (order.length === 0) return { pack, questions };
  const week = Math.floor(dayNumber(day) / 7);
  const start = (((week * SPECIAL_SIZE) % order.length) + order.length) % order.length;
  const players = new Set<string>();
  const take = (at: number): void => {
    const question = order[((at % order.length) + order.length) % order.length] as Question;
    const ids = playersOf(question);
    if (questions.includes(question) || ids.some((id) => players.has(id)) || factKeysOf(question).some((key) => exclude.has(key))) return;
    for (const id of ids) players.add(id);
    questions.push(question);
  };
  // This week's five first. A question that cannot be used is replaced from half a pack away,
  // not from next week's five.
  for (let step = 0; step < SPECIAL_SIZE; step += 1) take(start + step);
  const far = start + Math.floor(order.length / 2);
  for (let step = 0; step < order.length && questions.length < SPECIAL_SIZE; step += 1) take(far + step);
  return { pack, questions };
}
