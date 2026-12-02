import { describe, expect, it } from 'vitest';
import { bestLine, bustCard, bustOver, bustPassesLeft, bustScore, bustTier, bustTotal, isBust, newBust, passCard, saveBust, stopBust, takeCard } from '../../src/modes/bust';
import { CUTS_BEST, advanceCut, cutsAt, cutsBoards, cutsOver, cutsPoints, cutsResult, cutsScore, cutsTier, newCuts, pickCut, saveCuts } from '../../src/modes/cuts';
import { dayShown } from '../../src/modes/daily';
import { NAMEPLATE_GUESSES, cluesOpen, guessPlate, keyMarks, markGuess, nameplateEntry, newNameplate, plateOver, plateScore, plateSolved, plateTier, saveNameplate } from '../../src/modes/nameplate';
import { newRank, placeRank, rankAnswer, rankCard, rankOver, rankPlaced, rankResults, rankScore, saveRank } from '../../src/modes/rank';
import { SQUAD_MISTAKES, clearPicks, newSquads, saveSquads, shuffleTiles, squadsMissed, squadsOver, squadsScore, squadsTier, squadsWon, submitSquad, togglePick } from '../../src/modes/squads';
import { addDays } from '../../src/shared/dates';
import {
  BUST_PASSES,
  CUT_TOP_POINTS,
  GAME_CYCLE,
  bestBust,
  boardKey,
  countSplits,
  dailyPick,
  dayOffset,
  judgeCut,
  nameWords,
  onBoard,
  plateAnswer,
  plateLetters,
  type BustPuzzle,
  type CutsBoard,
  type CutsSet,
  type NameplateEntry,
  type NameplateSet,
  type RankPuzzle,
  type SquadPuzzle,
  type StatCard,
} from '../../src/shared/games';
import type { DayManifest } from '../../src/shared/types';
import { line, more } from '../helpers/questions';

const FROM = '2026-12-01';

describe('a list of daily puzzles', () => {
  const items = Array.from({ length: 10 }, (_, i) => `item-${i}`);

  it('gives each date its place in the list and starts again when the list runs out', () => {
    expect(dayOffset(FROM, FROM, 10)).toBe(0);
    expect(dayOffset(addDays(FROM, 3), FROM, 10)).toBe(3);
    expect(dayOffset(addDays(FROM, 10), FROM, 10)).toBe(0);
    expect(dayOffset(addDays(FROM, -1), FROM, 10)).toBe(9);
    expect(() => dayOffset(FROM, FROM, 0)).toThrow();
    expect(dailyPick(items, addDays(FROM, 4), FROM)).toBe('item-4');
    expect(GAME_CYCLE).toBe(90);
  });

  it('passes the turn half a list away when the day’s item would give something away, then onward', () => {
    expect(dailyPick(items, addDays(FROM, 2), FROM, (item) => item === 'item-2')).toBe('item-7');
    expect(dailyPick(items, addDays(FROM, 2), FROM, (item) => item === 'item-2' || item === 'item-7')).toBe('item-8');
    // the next day carries on in the fixed order
    expect(dailyPick(items, addDays(FROM, 3), FROM, (item) => item === 'item-2')).toBe('item-3');
    // if everything clashes, the day keeps its own item rather than nothing
    expect(dailyPick(items, addDays(FROM, 2), FROM, () => true)).toBe('item-2');
  });
});

// ---------------------------------------------------------------- Deep Cuts

/** Twelve leaders: clear places down to a tie at tenth, then two more below the board. */
function board(overrides: Partial<CutsBoard> = {}): CutsBoard {
  return {
    league: 'nhl',
    stat: 'goals',
    season: 2024,
    seasonLabel: '2023–24',
    source: 'test',
    rows: [
      [0, 60],
      [1, 55],
      [2, 55],
      [3, 50],
      [4, 48],
      [5, 47],
      [6, 46],
      [7, 45],
      [8, 44],
      [9, 40],
      [10, 40],
      [11, 39],
      [12, 30],
    ],
    ...overrides,
  };
}

describe('Deep Cuts boards', () => {
  it('is the top ten plus anyone tied with tenth, with shared places', () => {
    const rows = onBoard(board());
    expect(rows.map((row) => row.name)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rows.map((row) => row.place)).toEqual([1, 2, 2, 4, 5, 6, 7, 8, 9, 10, 10]);
    expect(rows.map((row) => row.tied)).toEqual([false, true, true, false, false, false, false, false, false, true, true]);
  });

  it('pays more the deeper the cut, the same for players level on a total, never more than the top prize', () => {
    const points = onBoard(board()).map((row) => row.points);
    expect(points).toEqual([10, 30, 30, 40, 50, 60, 70, 80, 90, CUT_TOP_POINTS, CUT_TOP_POINTS]);
    expect(Math.max(...points)).toBe(100);
  });

  it('judges a name: on the board, among the leaders below it, or not counted at all', () => {
    expect(judgeCut(board(), 4)).toMatchObject({ kind: 'board', row: { place: 5, points: 50, value: 48 } });
    expect(judgeCut(board(), 11)).toEqual({ kind: 'near', place: 12, value: 39, tied: false });
    expect(judgeCut(board(), 99)).toEqual({ kind: 'out' });
  });

  it('handles a short board without inventing rows', () => {
    const short = board({ rows: [[0, 9], [1, 7], [2, 7]] });
    expect(onBoard(short).map((row) => row.points)).toEqual([10, 30, 30]);
  });
});

describe('a game of Deep Cuts', () => {
  const boards = [board(), board({ league: 'nba', stat: 'points' }), board({ league: 'nfl', stat: 'passing_yards' })];

  it('takes one answer per board, shows it, then moves on', () => {
    const game = newCuts('2026-12-02', boards);
    expect(cutsAt(game)).toBe(0);
    expect(pickCut(game, 9)).toBe(true);
    expect(pickCut(game, 0)).toBe(false);
    expect(game.revealed).toBe(true);
    expect(cutsAt(game)).toBe(0);
    expect(cutsOver(game)).toBe(false);
    expect(advanceCut(game)).toBe(true);
    expect(advanceCut(game)).toBe(false);
    expect(cutsAt(game)).toBe(1);
    pickCut(game, null);
    advanceCut(game);
    pickCut(game, 12);
    expect(cutsOver(game)).toBe(false);
    advanceCut(game);
    expect(cutsOver(game)).toBe(true);
    expect(pickCut(game, 0)).toBe(false);
    expect(cutsResult(game, 0)).toMatchObject({ kind: 'board' });
    expect(cutsResult(game, 1)).toEqual({ kind: 'pass' });
    expect(cutsResult(game, 2)).toMatchObject({ kind: 'near' });
    expect(cutsScore(game)).toBe(100);
    expect(cutsPoints(cutsResult(game, 1))).toBe(0);
  });

  it('tops out at three bottom-of-the-board answers', () => {
    const game = newCuts('2026-12-02', boards);
    for (let i = 0; i < 3; i += 1) {
      pickCut(game, 10);
      advanceCut(game);
    }
    expect(cutsScore(game)).toBe(CUTS_BEST);
    expect(cutsTier(CUTS_BEST)).toBe('Hall of Famer');
    expect(cutsTier(0)).toBe('Benched');
    expect(cutsTier(60)).toBe('Starter');
  });

  it('carries on from what was saved, dropping anything that does not fit', () => {
    const game = newCuts('2026-12-02', boards);
    pickCut(game, 3);
    const resumed = newCuts('2026-12-02', boards, saveCuts(game));
    expect(resumed.picks).toEqual([3]);
    expect(resumed.revealed).toBe(true);
    expect(newCuts('2026-12-02', boards, { picks: [1, 2, 3, 4, 5], revealed: false }).picks).toHaveLength(3);
    expect(newCuts('2026-12-02', boards, { picks: ['x' as unknown as number], revealed: true }).picks).toEqual([null]);
    expect(newCuts('2026-12-02', boards, { picks: [], revealed: true }).revealed).toBe(false);
  });

  it('never opens a leaderboard that the same day’s rounds draw on', () => {
    const list = Array.from({ length: 6 }, (_, i) => board({ season: 2015 + i, seasonLabel: `s${i}` }));
    const set: CutsSet = {
      v: 1,
      id: 't',
      sources: {},
      names: { nhl: [], nba: [], nfl: [] },
      boards: [...list, board({ league: 'nba', stat: 'points' }), board({ league: 'nfl', stat: 'passing_yards' })],
      order: { nhl: [0, 1, 2, 3, 4, 5], nba: [6], nfl: [7] },
    };
    const day = addDays(FROM, 1);
    const clear = cutsBoards(set, day, FROM, dayShown(null));
    expect(clear.map((entry) => entry.league)).toEqual(['nhl', 'nba', 'nfl']);
    expect(clear[0]!.season).toBe(2016);
    // A round that day asks about 2015–16 NHL goals: the board steps aside for the one half a list away.
    const question = { ...line(40, 38), season: 2016 };
    const manifest = { v: 1, date: day, sources: {}, rounds: { nhl: [question], nba: [], nfl: [], mixed: [] } } as DayManifest;
    const shown = dayShown(manifest);
    expect(shown.boards.has(boardKey('nhl', 'goals', 2016))).toBe(true);
    expect(cutsBoards(set, day, FROM, shown)[0]!.season).toBe(2019);
  });
});

// ------------------------------------------------------------------- Squads

const PUZZLE: SquadPuzzle = {
  scope: 'nhl',
  groups: [
    { label: 'A', rule: { kind: 'initials' }, members: ['a1', 'a2', 'a3', 'a4'] },
    { label: 'B', rule: { kind: 'double' }, members: ['b1', 'b2', 'b3', 'b4'] },
    { label: 'C', rule: { kind: 'camel' }, members: ['c1', 'c2', 'c3', 'c4'] },
    { label: 'D', rule: { kind: 'letters' }, members: ['d1', 'd2', 'd3', 'd4'] },
  ],
};

function pick(game: ReturnType<typeof newSquads>, names: string[]): void {
  clearPicks(game);
  for (const name of names) togglePick(game, name);
}

describe('counting the ways a grid can be split', () => {
  const tiles = PUZZLE.groups.flatMap((group) => group.members);
  const fits = PUZZLE.groups.map((group) => new Set(group.members));

  it('finds exactly one split for a clean grid', () => {
    expect(countSplits(fits, tiles)).toBe(1);
  });

  it('finds more than one when a name could swap groups', () => {
    // a1 also fits B and b1 also fits A: they can trade places.
    const loose = [new Set([...fits[0]!, 'b1']), new Set([...fits[1]!, 'a1']), fits[2]!, fits[3]!];
    expect(countSplits(loose, tiles)).toBe(2);
  });

  it('finds none when a group cannot be filled', () => {
    expect(countSplits([new Set(['a1', 'a2', 'a3']), fits[1]!, fits[2]!, fits[3]!], tiles)).toBe(0);
  });
});

describe('a game of Squads', () => {
  it('deals the same shuffled grid to everyone for a day', () => {
    const one = newSquads('2026-12-02', PUZZLE, 'v1');
    const two = newSquads('2026-12-02', PUZZLE, 'v1');
    expect(one.tiles).toEqual(two.tiles);
    expect([...one.tiles].sort()).toEqual(PUZZLE.groups.flatMap((group) => group.members).sort());
    expect(newSquads('2026-12-03', PUZZLE, 'v1').tiles).not.toEqual(one.tiles);
  });

  it('lets four names be picked, no more, and unpicked again', () => {
    const game = newSquads('2026-12-02', PUZZLE, 'v1');
    for (const name of ['a1', 'a2', 'a3', 'a4']) expect(togglePick(game, name)).toBe(true);
    expect(togglePick(game, 'b1')).toBe(false);
    expect(togglePick(game, 'a4')).toBe(true);
    expect(game.picked).toEqual(['a1', 'a2', 'a3']);
    expect(togglePick(game, 'nobody')).toBe(false);
    expect(submitSquad(game)).toEqual({ kind: 'ignored' });
  });

  it('takes a found group off the grid and records the guess', () => {
    const game = newSquads('2026-12-02', PUZZLE, 'v1');
    pick(game, ['b1', 'b2', 'b3', 'b4']);
    expect(submitSquad(game)).toEqual({ kind: 'solved', group: 1 });
    expect(game.tiles).toHaveLength(12);
    expect(game.solved).toEqual([1]);
    expect(game.guesses).toEqual([[1, 1, 1, 1]]);
    expect(game.mistakes).toBe(0);
    expect(game.picked).toEqual([]);
  });

  it('says when a wrong guess was one away, and never charges the same four twice', () => {
    const game = newSquads('2026-12-02', PUZZLE, 'v1');
    pick(game, ['a1', 'a2', 'a3', 'b1']);
    expect(submitSquad(game)).toEqual({ kind: 'close' });
    expect(game.mistakes).toBe(1);
    expect(submitSquad(game)).toEqual({ kind: 'repeat' });
    pick(game, ['b1', 'a3', 'a2', 'a1']);
    expect(submitSquad(game)).toEqual({ kind: 'repeat' });
    expect(game.mistakes).toBe(1);
    pick(game, ['a1', 'a2', 'b1', 'b2']);
    expect(submitSquad(game)).toEqual({ kind: 'wrong' });
    expect(game.mistakes).toBe(2);
  });

  it('ends after four mistakes and shows what was missed', () => {
    const game = newSquads('2026-12-02', PUZZLE, 'v1');
    pick(game, ['a1', 'a2', 'a3', 'a4']);
    submitSquad(game);
    const wrong = [['b1', 'b2', 'b3', 'c1'], ['b1', 'b2', 'b3', 'c2'], ['b1', 'b2', 'b3', 'c3'], ['b1', 'b2', 'b3', 'c4']];
    for (const names of wrong) {
      pick(game, names);
      submitSquad(game);
    }
    expect(game.mistakes).toBe(SQUAD_MISTAKES);
    expect(squadsOver(game)).toBe(true);
    expect(squadsWon(game)).toBe(false);
    expect(squadsMissed(game)).toEqual([1, 2, 3]);
    expect(squadsScore(game)).toBe(1);
    expect(squadsTier(game)).toBe('Benched');
    expect(togglePick(game, 'b1')).toBe(false);
  });

  it('is won by finding all four, and rated by the mistakes along the way', () => {
    const clean = newSquads('2026-12-02', PUZZLE, 'v1');
    for (const group of PUZZLE.groups) {
      pick(clean, group.members);
      submitSquad(clean);
    }
    expect(squadsWon(clean)).toBe(true);
    expect(squadsScore(clean)).toBe(4);
    expect(squadsTier(clean)).toBe('Hall of Famer');

    const scrappy = newSquads('2026-12-02', PUZZLE, 'v1');
    for (const names of [['a1', 'a2', 'a3', 'b1'], ['a1', 'a2', 'a3', 'b2'], ['a1', 'a2', 'a3', 'b3']]) {
      pick(scrappy, names);
      submitSquad(scrappy);
    }
    for (const group of PUZZLE.groups) {
      pick(scrappy, group.members);
      submitSquad(scrappy);
    }
    expect(squadsWon(scrappy)).toBe(true);
    expect(squadsTier(scrappy)).toBe('Starter');
  });

  it('carries on from what was saved, keeping the order of the tiles', () => {
    const game = newSquads('2026-12-02', PUZZLE, 'v1');
    pick(game, ['c1', 'c2', 'c3', 'c4']);
    submitSquad(game);
    pick(game, ['a1', 'a2', 'a3', 'b1']);
    submitSquad(game);
    shuffleTiles(game, () => 0.3);
    const resumed = newSquads('2026-12-02', PUZZLE, 'v1', saveSquads(game));
    expect(resumed.tiles).toEqual(game.tiles);
    expect(resumed.solved).toEqual([2]);
    expect(resumed.mistakes).toBe(1);
    expect(resumed.guesses).toEqual(game.guesses);
    expect(resumed.picked).toEqual([]);
    // tiles that do not match the grid fall back to the day's shuffle, without the solved group
    const odd = newSquads('2026-12-02', PUZZLE, 'v1', { tiles: ['zzz'], solved: [2, 2, 9], guesses: [], mistakes: 99 });
    expect(odd.tiles).toHaveLength(12);
    expect(odd.solved).toEqual([2]);
    expect(odd.mistakes).toBe(SQUAD_MISTAKES);
  });
});

// ------------------------------------------------------------ Blind Rank

function card(id: string, value: number, season = 2020): StatCard {
  return { id, name: `Player ${id}`, season, seasonLabel: String(season), value };
}

const RANK: RankPuzzle = { league: 'nba', stat: 'points', source: 'test', cards: [card('a', 1500), card('b', 2400), card('c', 1100), card('d', 2000), card('e', 1800)] };

describe('a game of Blind Rank', () => {
  it('deals one card at a time into the slot chosen, and a card stays put', () => {
    const game = newRank('2026-12-02', RANK);
    expect(rankCard(game)?.id).toBe('a');
    expect(placeRank(game, 3)).toBe(true);
    expect(placeRank(game, 3)).toBe(false);
    expect(placeRank(game, 9)).toBe(false);
    expect(rankPlaced(game)).toBe(1);
    expect(rankCard(game)?.id).toBe('b');
    expect(game.slots).toEqual([null, null, null, 0, null]);
  });

  it('scores one for every card in the slot its total earns', () => {
    expect(rankAnswer(RANK)).toEqual([1, 3, 4, 0, 2]);
    const perfect = newRank('2026-12-02', RANK);
    for (const slot of [3, 0, 4, 1, 2]) placeRank(perfect, slot);
    expect(rankOver(perfect)).toBe(true);
    expect(rankCard(perfect)).toBeUndefined();
    expect(rankResults(perfect)).toEqual([true, true, true, true, true]);
    expect(rankScore(perfect)).toBe(5);
    expect(placeRank(perfect, 0)).toBe(false);

    const off = newRank('2026-12-02', RANK);
    for (const slot of [0, 1, 2, 3, 4]) placeRank(off, slot);
    expect(rankResults(off)).toEqual([false, false, false, false, false]);
    const some = newRank('2026-12-02', RANK);
    for (const slot of [3, 0, 4, 2, 1]) placeRank(some, slot);
    expect(rankScore(some)).toBe(3);
  });

  it('carries on from what was saved, and starts over from a save that cannot be right', () => {
    const game = newRank('2026-12-02', RANK);
    placeRank(game, 2);
    placeRank(game, 0);
    const resumed = newRank('2026-12-02', RANK, saveRank(game));
    expect(resumed.slots).toEqual([1, null, 0, null, null]);
    expect(rankCard(resumed)?.id).toBe('c');
    // the third card cannot be down before the first two
    expect(newRank('2026-12-02', RANK, { slots: [2, null, null, null, null] }).slots).toEqual([null, null, null, null, null]);
    expect(newRank('2026-12-02', RANK, { slots: [0, 0, null, null, null] }).slots).toEqual([null, null, null, null, null]);
    expect(newRank('2026-12-02', RANK, { slots: [0] }).slots).toEqual([null, null, null, null, null]);
  });
});

// -------------------------------------------------------------------- Bust

const BUST: BustPuzzle = {
  league: 'nfl',
  stat: 'rushing_yards',
  source: 'test',
  target: 3000,
  cards: [card('a', 1200), card('b', 900), card('c', 1500), card('d', 700), card('e', 1100), card('f', 1300), card('g', 800), card('h', 1000)],
};

describe('the best a Bust deck allows', () => {
  it('is the largest total that stays at or under the target within the passes', () => {
    // 1200 + 1100 + 700 = 3000, passing on b and c
    expect(bestBust(BUST)).toBe(3000);
    expect(bestLine(BUST).reduce((sum, at) => sum + BUST.cards[at]!.value, 0)).toBe(3000);
  });

  it('respects the limit on passes', () => {
    const deck = { target: 1000, cards: [card('a', 600), card('b', 600), card('c', 600), card('d', 600), card('e', 400)] };
    // Reaching the 400 needs four passes, or taking a 600 first: 600 + 400 after three passes.
    expect(bestBust(deck, 3)).toBe(1000);
    expect(bestBust(deck, 2)).toBe(600);
    expect(bestBust({ target: 100, cards: [card('a', 600)] })).toBe(0);
  });
});

describe('a game of Bust', () => {
  it('adds a taken card, lets three go by, and ends on a stop', () => {
    const game = newBust('2026-12-02', BUST);
    expect(bustCard(game)?.id).toBe('a');
    expect(takeCard(game)).toBe(true);
    expect(bustTotal(game)).toBe(1200);
    expect(passCard(game)).toBe(true);
    expect(passCard(game)).toBe(true);
    expect(bustPassesLeft(game)).toBe(BUST_PASSES - 2);
    expect(takeCard(game)).toBe(true);
    expect(bustTotal(game)).toBe(1900);
    expect(stopBust(game)).toBe(true);
    expect(bustOver(game)).toBe(true);
    expect(takeCard(game)).toBe(false);
    expect(passCard(game)).toBe(false);
    expect(stopBust(game)).toBe(false);
    expect(bustScore(game)).toBe(1900);
    expect(bustCard(game)).toBeUndefined();
  });

  it('runs out of passes', () => {
    const game = newBust('2026-12-02', BUST);
    for (let i = 0; i < BUST_PASSES; i += 1) expect(passCard(game)).toBe(true);
    expect(passCard(game)).toBe(false);
    expect(bustPassesLeft(game)).toBe(0);
  });

  it('scores nothing after going over', () => {
    const game = newBust('2026-12-02', BUST);
    takeCard(game);
    takeCard(game);
    takeCard(game);
    expect(bustTotal(game)).toBe(3600);
    expect(isBust(game)).toBe(true);
    expect(bustOver(game)).toBe(true);
    expect(bustScore(game)).toBe(0);
    expect(bustTier(game)).toBe('Benched');
  });

  it('rates a safe finish by how close it was, and only the exact number gets the top title', () => {
    const exact = newBust('2026-12-02', BUST, { moves: ['take', 'pass', 'pass', 'take', 'take'], stopped: true });
    expect(bustScore(exact)).toBe(3000);
    expect(bustTier(exact)).toBe('Hall of Famer');
    const near = newBust('2026-12-02', { ...BUST, target: 3050 }, { moves: ['take', 'pass', 'pass', 'take', 'take'], stopped: true });
    expect(bustTier(near)).toBe('MVP');
    const far = newBust('2026-12-02', BUST, { moves: ['take'], stopped: true });
    expect(bustTier(far)).toBe('Rookie');
  });

  it('replays a saved game through the rules, so a damaged save cannot make an impossible one', () => {
    const game = newBust('2026-12-02', BUST);
    takeCard(game);
    passCard(game);
    const resumed = newBust('2026-12-02', BUST, saveBust(game));
    expect(resumed.moves).toEqual(['take', 'pass']);
    expect(resumed.stopped).toBe(false);
    const tooManyPasses = newBust('2026-12-02', BUST, { moves: ['pass', 'pass', 'pass', 'pass', 'pass'], stopped: false });
    expect(tooManyPasses.moves).toEqual(['pass', 'pass', 'pass']);
    const pastTheBust = newBust('2026-12-02', BUST, { moves: ['take', 'take', 'take', 'take', 'take'], stopped: false });
    expect(pastTheBust.moves).toEqual(['take', 'take', 'take']);
    expect(newBust('2026-12-02', BUST, { moves: ['junk' as 'take'], stopped: false }).moves).toEqual([]);
  });

  it('ends when the deck runs out', () => {
    const small = { ...BUST, target: 99_999 };
    const game = newBust('2026-12-02', small);
    for (let i = 0; i < small.cards.length; i += 1) takeCard(game);
    expect(bustOver(game)).toBe(true);
    expect(isBust(game)).toBe(false);
    expect(bustScore(game)).toBe(8500);
  });
});

// --------------------------------------------------------------- Nameplate

function entry(name: string, answer: string, id = 'p1'): NameplateEntry {
  return {
    id,
    league: 'nhl',
    name,
    answer,
    initials: 'X. Y.',
    position: 'Forward',
    first: '2018–19',
    last: '2023–24',
    seasons: 5,
    teams: ['Calgary Flames'],
    teamsNote: 'all',
    best: { season: '2022–23', line: [{ stat: 'goals', value: 40 }] },
    leads: [],
    source: 'test',
  };
}

describe('the surname on a nameplate', () => {
  it('drops suffixes and folds accents', () => {
    expect(nameWords('Jimmy Butler III')).toEqual(['Jimmy', 'Butler']);
    expect(nameWords('Odell Beckham Jr.')).toEqual(['Odell', 'Beckham']);
    expect(plateLetters('Stützle')).toBe('STUTZLE');
    expect(plateAnswer('Tim Stützle')).toBe('STUTZLE');
    expect(plateAnswer('Marvin Harrison Jr.')).toBe('HARRISON');
  });

  it('turns down names that would not make a fair plate', () => {
    expect(plateAnswer('James van Riemsdyk')).toBeNull();
    expect(plateAnswer('Ryan O’Reilly')).toBeNull();
    expect(plateAnswer("Ja'Marr Chase")).toBe('CHASE');
    expect(plateAnswer('JuJu Smith-Schuster')).toBeNull();
    expect(plateAnswer('Bo Nix')).toBeNull();
    expect(plateAnswer('Giannis Antetokounmpo')).toBeNull();
    expect(plateAnswer('Pelé')).toBeNull();
  });
});

describe('marking a Nameplate guess', () => {
  it('marks right place, wrong place and not in the name', () => {
    expect(markGuess('TKACHUK', 'STONEWA')).toEqual(['none', 'name', 'none', 'none', 'none', 'none', 'name']);
    expect(markGuess('TKACHUK', 'TKACHUK')).toEqual(Array(7).fill('place'));
  });

  it('marks a letter no more times than the name has it', () => {
    // LEVEL has two Es and two Ls; a guess with three Es gets only two marked.
    expect(markGuess('LEVEL', 'EEEAA')).toEqual(['name', 'place', 'none', 'none', 'none']);
    expect(markGuess('BROWN', 'BOBBY')).toEqual(['place', 'name', 'none', 'none', 'none']);
    expect(markGuess('ALLEN', 'LLAMA')).toEqual(['name', 'place', 'name', 'none', 'none']);
  });
});

describe('a game of Nameplate', () => {
  const brown = entry('Jaylen Brown', 'BROWN');

  it('takes only whole guesses made of letters, and does not charge a repeat', () => {
    const game = newNameplate('2026-12-02', brown);
    expect(guessPlate(game, 'BRO')).toBe('short');
    expect(guessPlate(game, 'BR0WN')).toBe('letters');
    expect(guessPlate(game, 'green')).toBe('miss');
    expect(guessPlate(game, ' GREEN ')).toBe('repeat');
    expect(game.guesses).toEqual(['GREEN']);
    expect(guessPlate(game, 'brown')).toBe('solved');
    expect(plateSolved(game)).toBe(true);
    expect(plateOver(game)).toBe(true);
    expect(guessPlate(game, 'WHITE')).toBe('ignored');
    expect(plateScore(game)).toBe(NAMEPLATE_GUESSES + 1 - 2);
    expect(plateTier(game)).toBe('Hall of Famer');
  });

  it('opens one clue per miss and ends after six guesses', () => {
    const game = newNameplate('2026-12-02', brown);
    expect(cluesOpen(game)).toEqual([]);
    const tries = ['GREEN', 'WHITE', 'BLACK', 'JAMES', 'SMITH'];
    tries.forEach((guess, i) => {
      expect(guessPlate(game, guess)).toBe('miss');
      expect(cluesOpen(game)).toHaveLength(i + 1);
    });
    expect(cluesOpen(game)).toEqual(['position', 'era', 'teams', 'best', 'first']);
    expect(guessPlate(game, 'JONES')).toBe('lost');
    expect(plateOver(game)).toBe(true);
    expect(plateSolved(game)).toBe(false);
    expect(plateScore(game)).toBe(0);
    expect(plateTier(game)).toBe('Benched');
  });

  it('remembers the best mark each letter has earned, for the keyboard', () => {
    const game = newNameplate('2026-12-02', brown);
    guessPlate(game, 'NOBLE');
    guessPlate(game, 'BROOM');
    const marks = keyMarks(game);
    expect(marks.get('B')).toBe('place');
    expect(marks.get('O')).toBe('place');
    expect(marks.get('N')).toBe('name');
    expect(marks.get('L')).toBe('none');
    expect(marks.has('Z')).toBe(false);
  });

  it('replays saved guesses through the rules', () => {
    const game = newNameplate('2026-12-02', brown);
    guessPlate(game, 'GREEN');
    guessPlate(game, 'WHITE');
    const resumed = newNameplate('2026-12-02', brown, saveNameplate(game));
    expect(resumed.guesses).toEqual(['GREEN', 'WHITE']);
    const odd = newNameplate('2026-12-02', brown, { guesses: ['GREEN', 'GREEN', 'TOOLONG', 42 as unknown as string, 'BROWN', 'WHITE'] });
    expect(odd.guesses).toEqual(['GREEN', 'BROWN']);
    expect(plateSolved(odd)).toBe(true);
  });

  it('never uses a player who is in the same day’s rounds', () => {
    const set: NameplateSet = { v: 1, id: 't', sources: {}, entries: [entry('A One', 'ONE', 'p1'), entry('B Two', 'TWO', 'p2'), entry('C Three', 'THREE', 'p3'), entry('D Four', 'FOUR', 'p4')] };
    expect(nameplateEntry(set, FROM, FROM, dayShown(null)).id).toBe('p1');
    const question = { ...more(40, 30), a: { id: 'p1', name: 'A One', value: 40 }, b: { id: 'zz', name: 'Z', value: 30 } };
    const manifest = { v: 1, date: FROM, sources: {}, rounds: { nhl: [question], nba: [], nfl: [], mixed: [] } } as DayManifest;
    expect(nameplateEntry(set, FROM, FROM, dayShown(manifest)).id).toBe('p3');
  });
});
