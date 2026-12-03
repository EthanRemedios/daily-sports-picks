import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkExtras, type ExtrasBundle } from '../../scripts/lib/extras';
import { loadFacts } from '../../scripts/lib/facts';
import { nameplateLeague, rankSubject, bustSubject, squadScope } from '../../scripts/lib/games';
import { dailyKeys, latestExtras, loadLedger } from '../../scripts/lib/ledger';
import { contentPaths, extrasFile } from '../../scripts/lib/paths';
import { readIndex, readPublished, readPublishedExtras, validateContent } from '../../scripts/lib/validate';
import { bustPuzzle } from '../../src/modes/bust';
import { cutsBoards } from '../../src/modes/cuts';
import { dayShown } from '../../src/modes/daily';
import { factsShown } from '../../src/modes/deck';
import { nameplateEntry } from '../../src/modes/nameplate';
import { rankPuzzle } from '../../src/modes/rank';
import { squadPuzzle } from '../../src/modes/squads';
import { dailyMystery } from '../../src/modes/mystery';
import { LEAGUES, STATS } from '../../src/shared/catalog';
import { addDays } from '../../src/shared/dates';
import type { ArcadePool, MysterySet, PartySet } from '../../src/shared/extras';
import {
  BUST_CARDS,
  BUST_PASSES,
  CUT_SIZE,
  CUT_TOP_POINTS,
  GAME_CYCLE,
  NAMEPLATE_MAX,
  NAMEPLATE_MIN,
  RANK_CARDS,
  SQUAD_GROUPS,
  SQUAD_SIZE,
  bestBust,
  boardKey,
  dayOffset,
  onBoard,
  plateAnswer,
  squadBoards,
  type BustSet,
  type CutsSet,
  type NameplateSet,
  type RankSet,
  type SquadSet,
} from '../../src/shared/games';
import { factKey, factKeysOf, subjectsOf } from '../../src/shared/keys';
import { PACKS, PACK_SETS, PACK_SET_SIZE, SPECIAL_SIZE, packForDay, packSets, specialQuestions } from '../../src/shared/packs';

/**
 * The five daily games, the packs and the specials, as they are actually
 * published in this repository.
 */

const paths = contentPaths();
const facts = loadFacts(paths);
const ledger = loadLedger(paths);
const latest = latestExtras(ledger)!;
const read = <T>(name: string): T => JSON.parse(readFileSync(extrasFile(paths, latest.id, name), 'utf8')) as T;
const arcade = read<ArcadePool>('arcade');
const mystery = read<MysterySet>('mystery');
const party = read<PartySet>('party');
const cuts = read<CutsSet>('cuts');
const squads = read<SquadSet>('squads');
const rank = read<RankSet>('rank');
const bust = read<BustSet>('bust');
const nameplate = read<NameplateSet>('nameplate');
const days = readPublished(paths);
const FROM = latest.entry.from;

describe('the five daily games as published', () => {
  it('has a puzzle for every day of the cycle in every game', () => {
    for (const league of LEAGUES) expect(cuts.order[league], league).toHaveLength(GAME_CYCLE);
    expect(squads.puzzles).toHaveLength(GAME_CYCLE);
    expect(rank.puzzles).toHaveLength(GAME_CYCLE);
    expect(bust.puzzles).toHaveLength(GAME_CYCLE);
    expect(nameplate.entries).toHaveLength(GAME_CYCLE);
  });

  it('builds every Deep Cuts board as a whole top ten, and keeps repeats of a board weeks apart', () => {
    for (const board of cuts.boards) {
      const rows = onBoard(board);
      const at = `${board.league} ${board.stat} ${board.seasonLabel}`;
      expect(rows.length, at).toBeGreaterThanOrEqual(CUT_SIZE);
      expect(rows[0]!.points, at).toBe(rows.filter((row) => row.value === rows[0]!.value).length * 10);
      expect(rows.at(-1)!.points, at).toBe(CUT_TOP_POINTS);
      for (const row of rows) expect(cuts.names[board.league][row.name], at).toBeTypeOf('string');
      // someone below the board is always on file, so "outside the top ten" can be said with confidence
      expect(board.rows.length, at).toBeGreaterThan(rows.length);
      expect(cuts.sources[board.source], at).toBeDefined();
    }
    for (const league of LEAGUES) {
      const order = cuts.order[league]!;
      // A league has fewer season leaderboards than the cycle has days, so boards come round again: never within a month.
      const last = new Map<number, number>();
      order.forEach((at, day) => {
        const before = last.get(at);
        if (before !== undefined) expect(day - before, `${league} board ${at}`).toBeGreaterThanOrEqual(30);
        last.set(at, day);
      });
      // and round the join, where day 90 is followed by day 1: still at least two weeks
      for (const [at, day] of last) expect(order.indexOf(at) + GAME_CYCLE - day, `${league} board ${at} across the join`).toBeGreaterThanOrEqual(14);
      expect(order.every((at) => cuts.boards[at]?.league === league)).toBe(true);
      // all three stats come up
      expect(new Set(order.map((at) => cuts.boards[at]!.stat))).toEqual(new Set(STATS[league].map((stat) => stat.key)));
    }
  });

  it('makes every Squads grid sixteen different names in four differently labelled groups', () => {
    squads.puzzles.forEach((puzzle, day) => {
      const at = `day ${day + 1}`;
      expect(puzzle.scope, at).toBe(squadScope(day));
      expect(puzzle.groups, at).toHaveLength(SQUAD_GROUPS);
      const names = puzzle.groups.flatMap((group) => group.members);
      expect(names, at).toHaveLength(SQUAD_GROUPS * SQUAD_SIZE);
      expect(new Set(names).size, at).toBe(names.length);
      expect(new Set(puzzle.groups.map((group) => group.label)).size, at).toBe(SQUAD_GROUPS);
      for (const group of puzzle.groups) expect(group.label.length, at).toBeGreaterThan(3);
    });
    // variety: many different headings over the cycle
    expect(new Set(squads.puzzles.flatMap((puzzle) => puzzle.groups.map((group) => group.label))).size).toBeGreaterThan(80);
  });

  it('deals Blind Rank out of order, with totals far enough apart to call', () => {
    rank.puzzles.forEach((puzzle, day) => {
      const at = `day ${day + 1}`;
      expect({ league: puzzle.league, stat: puzzle.stat }, at).toEqual(rankSubject(day));
      expect(puzzle.cards, at).toHaveLength(RANK_CARDS);
      const values = puzzle.cards.map((card) => card.value);
      expect(new Set(values).size, at).toBe(RANK_CARDS);
      const sorted = [...values].sort((x, y) => y - x);
      expect(values, at).not.toEqual(sorted);
      expect(values, at).not.toEqual([...sorted].reverse());
      expect(new Set(puzzle.cards.map((card) => card.id)).size, at).toBe(RANK_CARDS);
    });
  });

  it('sets every Bust target where it can be hit exactly, but not by taking everything', () => {
    bust.puzzles.forEach((puzzle, day) => {
      const at = `day ${day + 1}`;
      expect({ league: puzzle.league, stat: puzzle.stat }, at).toEqual(bustSubject(day));
      expect(puzzle.cards, at).toHaveLength(BUST_CARDS);
      expect(bestBust(puzzle), at).toBe(puzzle.target);
      // the first cards alone go over, so there is always a decision to make
      const total = puzzle.cards.reduce((sum, card) => sum + card.value, 0);
      expect(total, at).toBeGreaterThan(puzzle.target);
      // and the exact total cannot be reached without holding back at least once
      expect(bestBust(puzzle, 0), at).toBeLessThanOrEqual(puzzle.target);
      expect(BUST_PASSES).toBe(3);
    });
  });

  it('spells every Nameplate answer from the player’s surname, never the same spelling twice', () => {
    const answers = nameplate.entries.map((entry) => entry.answer);
    expect(new Set(answers).size).toBe(answers.length);
    nameplate.entries.forEach((entry, day) => {
      expect(entry.answer, entry.name).toBe(plateAnswer(entry.name));
      expect(entry.answer.length, entry.name).toBeGreaterThanOrEqual(NAMEPLATE_MIN);
      expect(entry.answer.length, entry.name).toBeLessThanOrEqual(NAMEPLATE_MAX);
      expect(entry.league, entry.name).toBe(nameplateLeague(day));
      expect(entry.teams.length, entry.name).toBeGreaterThan(0);
    });
  });
});

describe('nothing gives the day’s rounds away', () => {
  it('holds for every published day, for all five games', () => {
    expect(days.length).toBeGreaterThan(0);
    for (const { day, manifest } of days) {
      const shown = dayShown(manifest);
      for (const board of cutsBoards(cuts, day, FROM, shown)) expect(shown.boards.has(boardKey(board.league, board.stat, board.season)), `${day} cuts`).toBe(false);
      for (const key of squadBoards(squadPuzzle(squads, day, FROM, shown))) expect(shown.boards.has(key), `${day} squads`).toBe(false);
      for (const puzzle of [rankPuzzle(rank, day, FROM, shown), bustPuzzle(bust, day, FROM, shown)]) {
        for (const card of puzzle.cards) expect(shown.facts.has(factKey(puzzle.league, puzzle.stat, 'regular', card.season, card.id)), `${day} ${card.name}`).toBe(false);
      }
      const plate = nameplateEntry(nameplate, day, FROM, shown);
      expect(shown.players[plate.league].has(plate.id), `${day} nameplate`).toBe(false);
    }
  });

  it('still holds a full cycle later, when the lists come round again', () => {
    const { manifest } = days[0]!;
    const shown = dayShown(manifest);
    const later = addDays(FROM, GAME_CYCLE);
    expect(cutsBoards(cuts, later, FROM, dayShown(null))).toEqual(cutsBoards(cuts, FROM, FROM, dayShown(null)));
    for (const board of cutsBoards(cuts, later, FROM, shown)) expect(shown.boards.has(boardKey(board.league, board.stat, board.season))).toBe(false);
  });
});

describe('the checker catches a tampered game', () => {
  const rulesFor = (mutate: (bundle: Omit<ExtrasBundle, 'through'>) => void): string[] => {
    const bundle = structuredClone({ arcade, mystery, party, cuts, squads, rank, bust, nameplate });
    mutate(bundle);
    return [...new Set(checkExtras(bundle, facts, dailyKeys(ledger), latest.entry.through).map((issue) => issue.rule))];
  };

  it('accepts what is published', () => {
    expect(rulesFor(() => undefined)).toEqual([]);
  });

  it('flags a changed total on a board, a card or a target', () => {
    expect(rulesFor((bundle) => void (bundle.cuts.boards[0]!.rows[0]![1] += 1))).toContain('value');
    expect(rulesFor((bundle) => void (bundle.rank.puzzles[0]!.cards[0]!.value += 1))).toContain('value');
    expect(rulesFor((bundle) => void (bundle.bust.puzzles[0]!.cards[0]!.value += 1))).toEqual(expect.arrayContaining(['value']));
    expect(
      rulesFor((bundle) => {
        const puzzle = bundle.bust.puzzles[0]!;
        // more than every card together: nothing can reach it
        puzzle.target = puzzle.cards.reduce((sum, card) => sum + card.value, 1);
      }),
    ).toContain('reachable target');
  });

  it('flags a Squads grid that no longer has one solution, or a label that is not true', () => {
    expect(
      rulesFor((bundle) => {
        const [first, second] = bundle.squads.puzzles[0]!.groups;
        [first!.members[0], second!.members[0]] = [second!.members[0]!, first!.members[0]!];
      }),
    ).toContain('one solution');
  });

  it('flags a nameplate that does not match the records, and a repeated spelling', () => {
    expect(rulesFor((bundle) => void (bundle.nameplate.entries[0]!.answer = 'WRONG'))).toContain('clues');
    expect(rulesFor((bundle) => void (bundle.nameplate.entries[1] = { ...bundle.nameplate.entries[0]! }))).toEqual(expect.arrayContaining(['answer']));
  });

  it('flags a list that is short, or dealt in order', () => {
    expect(rulesFor((bundle) => void bundle.rank.puzzles.pop())).toContain('days');
    expect(rulesFor((bundle) => void bundle.rank.puzzles[0]!.cards.sort((x, y) => y.value - x.value))).toContain('deal');
  });

  it('flags a pool that can no longer fill a pack', () => {
    expect(rulesFor((bundle) => void (bundle.arcade.questions = bundle.arcade.questions.filter((question) => question.stat !== 'passing_yards')))).toContain('pack supply');
  });
});

describe('packs and specials on the published pool', () => {
  it('fills every pack: six sets of five, on theme, no player twice in a set', () => {
    for (const pack of PACKS) {
      const sets = packSets(arcade.questions, arcade.id, pack);
      expect(sets, pack.id).toHaveLength(PACK_SETS);
      for (const set of sets) {
        expect(set, pack.id).toHaveLength(PACK_SET_SIZE);
        expect(set.every((question) => pack.match(question)), pack.id).toBe(true);
        const players = set.flatMap((question) => subjectsOf(question).map((subject) => `${question.league}:${subject.id}`));
        expect(new Set(players).size, pack.id).toBe(players.length);
      }
    }
  });

  it('gives every published day a full special on the day’s theme that shows none of that day’s totals', () => {
    for (const { day, manifest } of days) {
      const rounds = Object.values(manifest.rounds).flat();
      const shown = factsShown(rounds);
      const special = specialQuestions(arcade.questions, arcade.id, day, shown);
      expect(special.pack, day).toBe(packForDay(day));
      expect(special.questions, day).toHaveLength(SPECIAL_SIZE);
      expect(special.questions.every((question) => special.pack.match(question)), day).toBe(true);
      expect(special.questions.some((question) => factKeysOf(question).some((key) => shown.has(key))), day).toBe(false);
    }
  });

  it('never repeats a special question in a whole cycle, on any weekday', () => {
    const rounds = new Map(days.map(({ day, manifest }) => [day, factsShown(Object.values(manifest.rounds).flat())]));
    const seen = new Map<string, string>();
    for (let i = 0; i < GAME_CYCLE; i += 1) {
      const day = addDays(FROM, i);
      const special = specialQuestions(arcade.questions, arcade.id, day, rounds.get(day) ?? new Set());
      expect(special.questions, day).toHaveLength(SPECIAL_SIZE);
      for (const question of special.questions) {
        expect(seen.get(question.id), `${question.id} on ${day}`).toBeUndefined();
        seen.set(question.id, day);
      }
    }
    expect(seen.size).toBe(GAME_CYCLE * SPECIAL_SIZE);
  });
});

describe('nothing comes round twice', () => {
  const shownOn = new Map(days.map(({ day, manifest }) => [day, dayShown(manifest)]));
  const cycle = Array.from({ length: GAME_CYCLE }, (_, i) => addDays(FROM, i));
  const distinct = (keys: string[]): number => new Set(keys).size;

  it('plays Squads, Blind Rank, Bust, Nameplate and Mystery Player straight through: a different one every day of the cycle', () => {
    expect(distinct(cycle.map((day) => JSON.stringify(squadPuzzle(squads, day, FROM, shownOn.get(day) ?? dayShown(null)).groups.map((group) => group.members))))).toBe(GAME_CYCLE);
    expect(distinct(cycle.map((day) => JSON.stringify(rankPuzzle(rank, day, FROM, shownOn.get(day) ?? dayShown(null)).cards)))).toBe(GAME_CYCLE);
    expect(distinct(cycle.map((day) => JSON.stringify(bustPuzzle(bust, day, FROM, shownOn.get(day) ?? dayShown(null)).cards)))).toBe(GAME_CYCLE);
    expect(distinct(cycle.map((day) => nameplateEntry(nameplate, day, FROM, shownOn.get(day) ?? dayShown(null)).id))).toBe(GAME_CYCLE);
    for (const league of LEAGUES) {
      const players = cycle.map((day) => dailyMystery(mystery.leagues[league], day, FROM, (shownOn.get(day) ?? dayShown(null)).players[league]).id);
      expect(distinct(players), league).toBe(GAME_CYCLE);
    }
  });

  it('never uses a card twice in Blind Rank or in Bust', () => {
    for (const set of [rank, bust]) {
      const cards = set.puzzles.flatMap((puzzle) => puzzle.cards.map((card) => `${puzzle.league}|${puzzle.stat}|${card.season}|${card.id}`));
      expect(distinct(cards)).toBe(cards.length);
    }
  });

  it('shows every Deep Cuts leaderboard once before any comes back', () => {
    for (const league of LEAGUES) {
      const boards = cycle.map((day) => {
        const board = cutsBoards(cuts, day, FROM, shownOn.get(day) ?? dayShown(null))[LEAGUES.indexOf(league)]!;
        return boardKey(board.league, board.stat, board.season);
      });
      const supply = cuts.boards.filter((board) => board.league === league).length;
      // A league has three stats a season, so there are only so many leaderboards; each is used once per pass.
      expect(distinct(boards.slice(0, Math.min(supply, GAME_CYCLE))), league).toBe(Math.min(supply, GAME_CYCLE));
    }
  });

  it('never makes a game step aside for the rounds of a published day', () => {
    for (const { day } of days) {
      const shown = shownOn.get(day)!;
      const at = dayOffset(day, FROM, GAME_CYCLE);
      expect(squadPuzzle(squads, day, FROM, shown), day).toBe(squads.puzzles[at]);
      expect(rankPuzzle(rank, day, FROM, shown), day).toBe(rank.puzzles[at]);
      expect(bustPuzzle(bust, day, FROM, shown), day).toBe(bust.puzzles[at]);
      expect(nameplateEntry(nameplate, day, FROM, shown), day).toBe(nameplate.entries[at]);
      cutsBoards(cuts, day, FROM, shown).forEach((board, i) => expect(board, day).toBe(cuts.boards[cuts.order[LEAGUES[i]!]![at]!]));
      for (const league of LEAGUES) {
        const list = mystery.leagues[league].players;
        expect(dailyMystery(mystery.leagues[league], day, FROM, shown.players[league]), day).toBe(list[dayOffset(day, FROM, list.length)]);
      }
      expect(specialQuestions(arcade.questions, arcade.id, day, shown.facts).questions, day).toEqual(specialQuestions(arcade.questions, arcade.id, day).questions);
    }
  });
});

describe('places on published questions', () => {
  it('are on every subject, in the day files and in the pool', () => {
    const subjects = [...days.flatMap(({ manifest }) => Object.values(manifest.rounds).flat()), ...arcade.questions].flatMap(subjectsOf);
    expect(subjects.length).toBeGreaterThan(500);
    for (const subject of subjects) {
      expect(subject.place, subject.name).toBeGreaterThanOrEqual(1);
      if (subject.tied !== undefined) expect(subject.tied).toBe(true);
    }
  });

  it('are checked against the fact records', () => {
    const tampered = days.map((published, i) => {
      if (i !== 0) return published;
      const manifest = structuredClone(published.manifest);
      const subject = subjectsOf(manifest.rounds.nhl[0]!)[0]!;
      subject.place = (subject.place ?? 1) + 1;
      return { ...published, manifest };
    });
    const result = validateContent({ days: tampered, index: readIndex(paths), ledger, facts, extras: readPublishedExtras(paths) });
    expect(result.issues.map((issue) => issue.rule)).toContain('place');
  });
});
