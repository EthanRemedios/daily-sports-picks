import { describe, expect, it } from 'vitest';
import { dayShown } from '../../src/modes/daily';
import { NAMEPLATE_GUESSES, cluesOpen, guessPlate, keyMarks, markGuess, nameplateEntry, newNameplate, plateOver, plateScore, plateSolved, plateTier, saveNameplate } from '../../src/modes/nameplate';
import { addDays } from '../../src/shared/dates';
import { GAME_CYCLE, countSplits, dailyPick, dayOffset, nameWords, plateAnswer, plateLetters, type NameplateEntry, type NameplateSet, type SquadPuzzle } from '../../src/shared/games';
import type { DayManifest } from '../../src/shared/types';
import { more } from '../helpers/questions';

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
