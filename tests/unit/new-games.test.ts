import { describe, expect, it } from 'vitest';
import { GRID_CATEGORIES, award, dealBoard, gridOver, leaders, newGrid, openSquare, rowLevels, rowValue, showAnswer, type GridBank, type GridQuestion } from '../../src/shared/grid';
import { RARE_SECONDS, RARITY, guessRare, newRare, rareOver, rareScore, rarityAt, saveRare, startPrompt, timeLeft, timeUp, type RarePrompt } from '../../src/shared/rare';
import { STATLINE_GUESSES, cluesShown, guessStatLine, initialsOf, lineCells, newStatLine, statClues, statOver, statScore, statSolved, type StatLinePuzzle } from '../../src/shared/statline';

const DAY = '2026-12-03';

// ------------------------------------------------------------- Stat Line

const PUZZLE: StatLinePuzzle = {
  league: 'nba',
  answer: 3,
  kind: 'nba',
  position: 'Point guard',
  seasons: [
    { season: 2016, seasonLabel: '2015–16', teams: ['Golden State Warriors'], line: { gp: 79, points: 2375, rebounds: 430, assists: 527, threes: 402 } },
    { season: 2021, seasonLabel: '2020–21', teams: ['Golden State Warriors'], line: { gp: 63, points: 2015, rebounds: 344, assists: 363, threes: 337 } },
  ],
  college: 'Davidson',
  born: 'Akron, OH, United States',
  career: ['2009–10', '2025–26'],
};

describe('Stat Line', () => {
  it('opens one clue per miss, five in all, initials last', () => {
    const clues = statClues(PUZZLE, 'Stephen Curry');
    expect(clues.map((clue) => clue.kind)).toEqual(['season', 'position', 'team', 'school', 'initials']);
    expect(clues.at(-1)).toEqual({ kind: 'initials', text: 'S. C.' });
    // with no second season and no school, later clues move up
    const thin = statClues({ ...PUZZLE, seasons: [PUZZLE.seasons[0]!], college: undefined }, 'Stephen Curry');
    expect(thin.map((clue) => clue.kind)).toEqual(['position', 'team', 'born', 'career', 'initials']);
    expect(initialsOf('Jimmy Butler III')).toBe('J. B.');
  });

  it('labels each league’s numbers the way the league does', () => {
    expect(lineCells('nba', PUZZLE.seasons[0]!)).toEqual([
      { label: 'GP', value: '79' },
      { label: 'PTS', value: '2,375' },
      { label: 'REB', value: '430' },
      { label: 'AST', value: '527' },
      { label: '3PM', value: '402' },
    ]);
    expect(lineCells('nhl', { season: 2019, seasonLabel: '2018–19', teams: [], line: { gp: 81, goals: 51, assists: 38, points: 89 } }).map((cell) => cell.label)).toEqual(['GP', 'G', 'A', 'P']);
  });

  it('scores 6 for the first guess down to 1 for the sixth, and 0 when it runs out', () => {
    const game = newStatLine(DAY, PUZZLE);
    expect(guessStatLine(game, 0)).toBe('miss');
    expect(cluesShown(game)).toBe(1);
    expect(guessStatLine(game, 0)).toBe('repeat');
    expect(game.guesses).toHaveLength(1);
    expect(guessStatLine(game, 3)).toBe('solved');
    expect(statSolved(game)).toBe(true);
    expect(statScore(game)).toBe(5);
    expect(guessStatLine(game, 1)).toBe('ignored');

    const lost = newStatLine(DAY, PUZZLE);
    for (let i = 0; i < STATLINE_GUESSES - 1; i += 1) expect(guessStatLine(lost, 10 + i)).toBe('miss');
    expect(guessStatLine(lost, 99)).toBe('lost');
    expect(statOver(lost)).toBe(true);
    expect(statScore(lost)).toBe(0);
    expect(cluesShown(lost)).toBe(STATLINE_GUESSES - 1);
  });

  it('comes back exactly as it was left', () => {
    const game = newStatLine(DAY, PUZZLE);
    guessStatLine(game, 7);
    guessStatLine(game, 8);
    const again = newStatLine(DAY, PUZZLE, JSON.parse(JSON.stringify({ guesses: game.guesses })));
    expect(again.guesses).toEqual([7, 8]);
    expect(newStatLine(DAY, PUZZLE, { guesses: 'nonsense' }).guesses).toEqual([]);
  });
});

// ------------------------------------------------------------ Rare Finds

const PROMPTS: RarePrompt[] = Array.from({ length: 7 }, (_, i) => ({
  id: `p${i}`,
  league: 'nhl',
  text: `Prompt ${i}`,
  answers: [
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 3],
  ],
}));

describe('Rare Finds', () => {
  it('sorts right answers into tiers by how well known they are', () => {
    const tiers = Array.from({ length: 10 }, (_, place) => rarityAt(place, 10));
    expect(tiers).toEqual([0, 0, 0, 0, 1, 1, 1, 2, 2, 3]);
    expect(RARITY.map((tier) => tier.points)).toEqual([10, 25, 50, 100]);
  });

  it('runs a 25-second clock per prompt; a wrong name costs only time', () => {
    const game = newRare(DAY, PROMPTS);
    expect(guessRare(game, 0, 0)).toEqual({ kind: 'ignored' }); // the clock has not started
    startPrompt(game, 1_000);
    expect(timeLeft(game, 6_000)).toBe((RARE_SECONDS - 5) * 1000);
    expect(guessRare(game, 9, 2_000)).toEqual({ kind: 'wrong' });
    expect(guessRare(game, 9, 2_500)).toEqual({ kind: 'repeat' });
    expect(guessRare(game, 3, 3_000)).toEqual({ kind: 'right', rarity: 3 });
    expect(rareScore(game)).toBe(100);
    // the next prompt runs out of time
    startPrompt(game, 10_000);
    expect(timeUp(game, 10_000 + RARE_SECONDS * 1000 - 1)).toBe(false);
    expect(timeUp(game, 10_000 + RARE_SECONDS * 1000)).toBe(true);
    expect(game.answers[1]).toEqual({ name: null, rarity: null });
    // an answer after the clock is up does not count
    startPrompt(game, 50_000);
    expect(guessRare(game, 0, 50_000 + RARE_SECONDS * 1000 + 1)).toEqual({ kind: 'late' });
    expect(game.answers).toHaveLength(3);
    expect(rareScore(game)).toBe(100);
  });

  it('keeps the clock across a reload, so reloading never buys time', () => {
    const game = newRare(DAY, PROMPTS);
    startPrompt(game, 1_000);
    const again = newRare(DAY, PROMPTS, JSON.parse(JSON.stringify(saveRare(game))));
    expect(timeLeft(again, 21_000)).toBe((RARE_SECONDS - 20) * 1000);
    // starting again does not restart a clock that is running
    startPrompt(again, 20_000);
    expect(guessRare(again, 0, 21_000)).toEqual({ kind: 'right', rarity: 0 });
    for (let i = 1; i < 7; i += 1) {
      startPrompt(again, 100_000 * (i + 1));
      guessRare(again, i % 4, 100_000 * (i + 1) + 10);
    }
    expect(rareOver(again)).toBe(true);
    expect(rareScore(again)).toBe(10 + 25 + 50 + 100 + 10 + 25 + 50);
  });
});

// ------------------------------------------------------------- Big Board

const CATEGORIES = ['a', 'b', 'c', 'd', 'e'];
const BANK: GridBank = {
  v: 1,
  id: 'test',
  sources: {},
  categories: CATEGORIES.map((id) => ({ id, name: id.toUpperCase(), blurb: '' })),
  questions: CATEGORIES.flatMap((category) =>
    [1, 2, 3, 4, 5].flatMap((level) => [0, 1].map((n): GridQuestion => ({ id: `${category}${level}${n}`, category, level: level as GridQuestion['level'], ask: `Q ${category}${level}`, answer: 'A' }))),
  ),
};

describe('Big Board', () => {
  it('deals four categories, one question per square at the row’s level', () => {
    const board = dealBoard(BANK, 3, 'seed');
    expect(board.categories).toHaveLength(GRID_CATEGORIES);
    expect(board.cells).toHaveLength(3);
    expect(rowLevels(3)).toEqual([1, 3, 5]);
    expect(rowLevels(5)).toEqual([1, 2, 3, 4, 5]);
    expect(board.cells[2]!.every((id) => id.slice(1, 2) === '5')).toBe(true);
    expect([0, 1, 2, 3, 4].map(rowValue)).toEqual([100, 200, 300, 400, 500]);
  });

  it('awards the square to the team that got it, once, and ends when the board is clear', () => {
    const game = newGrid(BANK, 3, ['Red', 'Blue'], 'seed');
    expect(openSquare(game, 2, 1)).toBe(true);
    expect(openSquare(game, 0, 0)).toBe(false); // one square at a time
    expect(award(game, 0)).toBe(false); // the answer has to be shown first
    showAnswer(game);
    expect(award(game, 1)).toBe(true);
    expect(game.teams.map((team) => team.score)).toEqual([0, 300]);
    expect(openSquare(game, 2, 1)).toBe(false); // played already
    for (let r = 0; r < 3; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        if (!openSquare(game, r, c)) continue;
        showAnswer(game);
        award(game, r === 0 ? 0 : -1);
      }
    }
    expect(gridOver(game)).toBe(true);
    expect(game.teams.map((team) => team.score)).toEqual([400, 300]);
    expect(leaders(game)).toEqual([0]);
  });
});
