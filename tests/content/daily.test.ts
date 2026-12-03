import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHORTEST_LIST, buildDaily, dailyFile, mysteryOn, readDailyIndex, serializeDaily } from '../../scripts/lib/daily';
import { loadFacts } from '../../scripts/lib/facts';
import { squadProblems, squadWorld } from '../../scripts/lib/games';
import { contentPaths } from '../../scripts/lib/paths';
import { loadConfig } from '../../scripts/lib/publish';
import { cutsBoards } from '../../src/modes/cuts';
import { dayShown } from '../../src/modes/daily';
import { STATS } from '../../src/shared/catalog';
import { addDays } from '../../src/shared/dates';
import { BUST_CARDS, GAME_CYCLE, RANK_CARDS, SQUAD_GROUPS, bestBust, onBoard, type BustSet, type CutsSet, type NameplateSet, type RankSet, type SquadSet } from '../../src/shared/games';
import { ALL_PICKS, dailyFor, parsePickKey, pickKey, pickLeagues, spanStart, type Pick } from '../../src/shared/picks';

/**
 * The daily games as published: one list per game per pick. Every puzzle
 * stays inside its pick (league and seasons), and nothing repeats inside a
 * list.
 */

const paths = contentPaths();
const index = readDailyIndex(paths);
const version = index.versions[0]!;
const read = <T>(game: 'cuts' | 'squads' | 'rank' | 'bust' | 'nameplate', pick: Pick): T => JSON.parse(readFileSync(dailyFile(paths, version.id, game, pick), 'utf8')) as T;
const inSpan = (pick: Pick, league: 'nhl' | 'nba' | 'nfl', season: number): boolean =>
  pickLeagues(pick).includes(league) && season >= spanStart(pick.span, version.through[league]) && season <= version.through[league];

describe('the published versions', () => {
  it('start on the launch day and cover every pick of every game', () => {
    expect(index.versions.map((ref) => ref.id)).toEqual(['d1']);
    expect(version.from).toBe(loadConfig(paths).launchDay);
    expect(dailyFor(index.versions, addDays(version.from, 400))?.id).toBe('d1');
    expect(dailyFor(index.versions, addDays(version.from, -1))).toBeNull();
    expect(ALL_PICKS).toHaveLength(12);
    for (const pick of ALL_PICKS) expect(parsePickKey(pickKey(pick))).toEqual(pick);
  });
});

describe.each(ALL_PICKS.map((pick) => [pickKey(pick), pick] as const))('pick %s', (_key, pick) => {
  const cuts = read<CutsSet>('cuts', pick);
  const squads = read<SquadSet>('squads', pick);
  const rank = read<RankSet>('rank', pick);
  const bust = read<BustSet>('bust', pick);
  const nameplate = read<NameplateSet>('nameplate', pick);

  it('has enough days in every list, and no list longer than a cycle', () => {
    for (const length of [squads.puzzles.length, rank.puzzles.length, bust.puzzles.length, nameplate.entries.length]) {
      expect(length).toBeGreaterThanOrEqual(SHORTEST_LIST);
      expect(length).toBeLessThanOrEqual(GAME_CYCLE);
    }
  });

  it('Deep Cuts: three boards a day inside the pick, each board shown once before any comes back', () => {
    const slots = Object.values(cuts.order);
    expect(slots).toHaveLength(3);
    for (const board of cuts.boards) expect(inSpan(pick, board.league, board.season), `${board.league} ${board.season}`).toBe(true);
    for (const order of slots) {
      const distinct = new Set(order).size;
      // A slot runs through all its boards, then starts again in the same order.
      order.forEach((at, day) => expect(at, `day ${day}`).toBe(order[day % distinct]));
    }
    // one league picked: one board per stat
    if (pick.league !== 'all') expect(Object.keys(cuts.order).sort()).toEqual(STATS[pick.league].map((stat) => stat.key).sort());
    const day = '2026-12-03';
    const boards = cutsBoards(cuts, day, version.from, dayShown(null));
    expect(boards).toHaveLength(3);
    for (const board of boards) expect(onBoard(board).length).toBeGreaterThanOrEqual(10);
  });

  it('Squads: fair grids inside the pick, never the same four names under one heading twice', () => {
    const groups = new Set<string>();
    for (const puzzle of squads.puzzles) {
      expect(puzzle.groups).toHaveLength(SQUAD_GROUPS);
      if (pick.league !== 'all') expect(puzzle.scope).toBe(pick.league);
      for (const group of puzzle.groups) {
        const key = `${JSON.stringify(group.rule)}|${group.members.join('|')}`;
        expect(groups.has(key), key).toBe(false);
        groups.add(key);
        if (group.rule.kind === 'top') expect(inSpan(pick, group.rule.league, group.rule.season)).toBe(true);
      }
    }
    expect(new Set(squads.puzzles.map((puzzle) => JSON.stringify(puzzle.groups.map((group) => group.members)))).size).toBe(squads.puzzles.length);
  });

  it('Blind Rank and Bust: every card inside the pick, and no card used twice in a list', () => {
    for (const [set, size] of [
      [rank, RANK_CARDS],
      [bust, BUST_CARDS],
    ] as const) {
      const cards = set.puzzles.flatMap((puzzle) => {
        expect(puzzle.cards).toHaveLength(size);
        return puzzle.cards.map((card) => {
          expect(inSpan(pick, puzzle.league, card.season), `${puzzle.league} ${card.season}`).toBe(true);
          return `${puzzle.league}|${puzzle.stat}|${card.season}|${card.id}`;
        });
      });
      expect(new Set(cards).size).toBe(cards.length);
    }
    for (const puzzle of bust.puzzles) expect(bestBust(puzzle)).toBe(puzzle.target);
  });

  it('Nameplate: players from the pick, a different name every day of the list', () => {
    expect(new Set(nameplate.entries.map((entry) => `${entry.league}:${entry.id}`)).size).toBe(nameplate.entries.length);
    expect(new Set(nameplate.entries.map((entry) => entry.answer)).size).toBe(nameplate.entries.length);
    for (const entry of nameplate.entries) expect(pickLeagues(pick)).toContain(entry.league);
  });
});

describe('rebuilding', () => {
  // A full rebuild takes about a minute; two picks, one wide and one narrow, show it is reproducible.
  const facts = loadFacts(paths);
  const picks = [parsePickKey('nhl-5')!, parsePickKey('all-10')!];
  const build = buildDaily(facts, version.id, loadConfig(paths).seed, mysteryOn(paths, version.from), picks);

  it('produces the published files byte for byte', () => {
    const files = serializeDaily(paths, build);
    expect(files.size).toBe(picks.length * 5);
    for (const [file, text] of files) expect(readFileSync(file, 'utf8'), file).toBe(text);
  });

  it('only fair Squads grids', () => {
    for (const pick of picks) {
      const bundle = build.lists.get(pickKey(pick))!;
      const world = squadWorld({ records: facts.records.filter((record) => inSpan(pick, record.league, record.season)), byKey: new Map(), sources: facts.sources });
      for (const puzzle of bundle.squads.puzzles) expect(squadProblems(puzzle, world), JSON.stringify(puzzle.groups.map((group) => group.label))).toEqual([]);
    }
  }, 120_000);
});
