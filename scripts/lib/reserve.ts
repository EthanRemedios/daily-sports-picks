import { LEAGUES } from '../../src/shared/catalog';
import { extrasFor, type ExtrasRef, type MysterySet, type ArcadePool } from '../../src/shared/extras';
import { boardKey, dayOffset, squadBoards, type BustSet, type CutsBoard, type CutsSet, type NameplateSet, type RankSet, type SquadSet } from '../../src/shared/games';
import { factKey, factKeysOf, subjectsOf } from '../../src/shared/keys';
import { specialQuestions } from '../../src/shared/packs';
import { playerRef } from './ledger';
import type { PublishedExtras } from './validate';

/**
 * What a date's other games put on screen: the Deep Cuts boards, the Squads
 * grid, the Blind Rank and Bust cards, the nameplate, the three mystery
 * players and the special.
 *
 * The four rounds of that date are generated around these, so no game ever
 * has to step aside for a round. That matters because a game that steps aside
 * shows a puzzle out of turn, and the same puzzle comes back on its own day:
 * with nothing to step aside for, every list is played straight through and
 * nothing repeats inside it.
 */
export interface Reserved {
  /** Single totals (league|stat|scope|season|player). */
  facts: ReadonlySet<string>;
  /** Season leaderboards (league|stat|season). */
  boards: ReadonlySet<string>;
  /** Players (league:id). */
  players: ReadonlySet<string>;
}

export const NOTHING_RESERVED: Reserved = { facts: new Set(), boards: new Set(), players: new Set() };

function parsed<T>(version: PublishedExtras, name: string): T | null {
  const text = version.files[name];
  return text === undefined ? null : (JSON.parse(text) as T);
}

/** A function from a date to what is reserved on it, given everything published outside the rounds. */
export function reservations(extras: readonly PublishedExtras[], refs: readonly ExtrasRef[] | undefined): (day: string) => Reserved {
  const cache = new Map<string, Reserved>();
  return (day) => {
    const ref = extrasFor(refs, day);
    const version = ref ? extras.find((entry) => entry.id === ref.id) : undefined;
    if (!ref || !version) return NOTHING_RESERVED;
    const hit = cache.get(day);
    if (hit) return hit;

    const facts = new Set<string>();
    const boards = new Set<string>();
    const players = new Set<string>();
    const turn = <T>(items: readonly T[]): T => items[dayOffset(day, ref.from, items.length)] as T;

    const cuts = parsed<CutsSet>(version, 'cuts');
    if (cuts) {
      for (const league of LEAGUES) {
        const board = cuts.boards[turn(cuts.order[league] ?? [])] as CutsBoard;
        boards.add(boardKey(board.league, board.stat, board.season));
      }
    }
    const squads = parsed<SquadSet>(version, 'squads');
    if (squads) for (const key of squadBoards(turn(squads.puzzles))) boards.add(key);
    for (const name of ['rank', 'bust'] as const) {
      const set = parsed<RankSet | BustSet>(version, name);
      if (!set) continue;
      const puzzle = turn(set.puzzles as ReadonlyArray<RankSet['puzzles'][number] | BustSet['puzzles'][number]>);
      for (const card of puzzle.cards) facts.add(factKey(puzzle.league, puzzle.stat, 'regular', card.season, card.id));
    }
    const nameplate = parsed<NameplateSet>(version, 'nameplate');
    if (nameplate) {
      const entry = turn(nameplate.entries);
      players.add(playerRef(entry.league, entry.id));
    }
    const mystery = parsed<MysterySet>(version, 'mystery');
    if (mystery) for (const league of LEAGUES) players.add(playerRef(league, turn(mystery.leagues[league].players).id));
    const arcade = parsed<ArcadePool>(version, 'arcade');
    if (arcade) {
      for (const question of specialQuestions(arcade.questions, arcade.id, day).questions) {
        for (const key of factKeysOf(question)) facts.add(key);
        for (const subject of subjectsOf(question)) players.add(playerRef(question.league, subject.id));
      }
    }
    const out = { facts, boards, players };
    cache.set(day, out);
    return out;
  };
}
