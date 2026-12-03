import { DAILY_MODES, MODE_NAME } from '../../src/router';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { askLine, choiceLabels, combinedNote, contextLine, explainLine, hintLine, revealLines, verdictLine } from '../../src/copy';
import { QUESTIONS_PER_ROUND } from '../../src/shared/catalog';
import { numberWord } from '../../src/shared/format';
import { ADVANCE_GUARD_MS, advance, answer, currentQuestion, getAttempt, isFinished, results, score, startAttempt } from '../../src/state';
import { closest, line, more } from '../helpers/questions';

describe('one round in memory', () => {
  const questions = [more(69, 57), line(52, 50), closest(44, [38, 46, 54]), more(31, 40), line(18, 20)];

  it('accepts exactly one answer per question, however often a button is tapped', () => {
    const attempt = startAttempt('2026-01-01', 'nhl', questions);
    expect(answer(attempt, 0, 1000)).toBe(true);
    // A second tap, on the same or another choice, changes nothing.
    expect(answer(attempt, 0, 1001)).toBe(false);
    expect(answer(attempt, 1, 1002)).toBe(false);
    expect(attempt.answers).toEqual([0]);
    expect(attempt.revealed).toBe(true);
    expect(score(attempt)).toBe(1);
  });

  it('will not skip the reveal on a double tap, then moves on', () => {
    const attempt = startAttempt('2026-01-02', 'nhl', questions);
    expect(advance(attempt, 0)).toBe(false); // nothing answered yet
    answer(attempt, 1, 5000);
    expect(advance(attempt, 5000 + ADVANCE_GUARD_MS - 1)).toBe(false);
    expect(attempt.index).toBe(0);
    expect(advance(attempt, 5000 + ADVANCE_GUARD_MS)).toBe(true);
    expect(attempt.index).toBe(1);
    expect(attempt.revealed).toBe(false);
    expect(advance(attempt, 99_999)).toBe(false); // question two has no answer yet
  });

  it('gives one point per correct answer and finishes after the fifth', () => {
    expect(questions).toHaveLength(QUESTIONS_PER_ROUND);
    const attempt = startAttempt('2026-01-03', 'nhl', questions);
    const picks = [0, 1, 1, 1, 0]; // right, wrong, right, right, wrong
    picks.forEach((pick, i) => {
      expect(currentQuestion(attempt)).toBe(questions[i]);
      answer(attempt, pick, i * 10_000);
      advance(attempt, i * 10_000 + ADVANCE_GUARD_MS);
    });
    expect(isFinished(attempt)).toBe(true);
    expect(results(attempt)).toEqual([true, false, true, true, false]);
    expect(score(attempt)).toBe(3);
    expect(answer(attempt, 0, 1e9)).toBe(false);
    expect(currentQuestion(attempt)).toBeUndefined();
  });

  it('keeps progress for the tab and separates days and rounds', () => {
    const first = startAttempt('2026-01-04', 'nba', questions);
    answer(first, 0, 0);
    expect(startAttempt('2026-01-04', 'nba', questions)).toBe(first);
    expect(getAttempt('2026-01-04', 'nfl')).toBeUndefined();
    expect(getAttempt('2026-01-05', 'nba')).toBeUndefined();
  });
});

describe('wording', () => {
  it('names the six games and the pick, in the page as in the game', () => {
    expect(numberWord(DAILY_MODES.length)).toBe('three');
    expect(numberWord(42)).toBe('42');
    // The static page text is written by hand, so it is checked against the game here.
    const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'index.html'), 'utf8').replace(/\s+/g, ' ');
    expect(page).toContain('Stat Line, Rare Finds and Nameplate every day'); // meta description
    expect(page).toContain('Three sports puzzles a day, and party games for a group.'); // link preview
    expect(page).toContain('Every day there are three new puzzles');
    for (const name of Object.values(MODE_NAME)) expect(page, name).toContain(`<strong>${name}.</strong>`);
    expect(page).toContain('the last 10 or the last 5');
    // Retired games are not offered any more.
    expect(page).not.toMatch(/Sudden Death|Blitz|Mystery Player|Deep Cuts|Squads|Blind Rank|Pick a round/);
  });

  it('prints the season, the stat and the unit in every question', () => {
    const who = more(69, 57);
    expect(contextLine(who)).toBe('2023–24 NHL regular season');
    expect(askLine(who)).toBe('Who had more goals?');
    expect(choiceLabels(who)).toEqual(['Player A', 'Player B']);

    const hl = line(52, 50);
    expect(askLine(hl)).toBe('Higher or lower than 50 goals?');
    expect(hintLine(hl)).toMatch(/^50 is the benchmark/);
    expect(choiceLabels(hl)).toEqual(['Higher', 'Lower']);

    const guess = { ...closest(4918, [4400, 4900, 5400]), league: 'nfl' as const, stat: 'passing_yards', unit: 'yards', seasonLabel: '2024' };
    expect(contextLine(guess)).toBe('2024 NFL regular season');
    expect(askLine(guess)).toBe('How many passing yards?');
    expect(hintLine(guess)).toBe('Pick the closest number.');
    expect(choiceLabels(guess)).toEqual(['4,400', '4,900', '5,400']);
    expect(explainLine(guess)).toMatch(/Passing yards/);
    expect(explainLine(who)).toBeNull();
  });

  it('flags a shortened season next to the season', () => {
    expect(contextLine({ ...more(), seasonLabel: '2012–13', seasonNote: '48 games per team' })).toBe('2012–13 NHL regular season (48 games per team)');
  });

  it('who had more: reveals both totals and the difference', () => {
    expect(revealLines(more(69, 57), 0)).toEqual(['Player A had 69 goals, Player B had 57.', 'The difference: 12 goals.']);
    expect(revealLines(more(56, 57), 0)).toEqual(['Player B had 57 goals, Player A had 56.', 'The difference: 1 goal.']);
  });

  it('higher or lower: reveals the total and how far it is from the benchmark', () => {
    expect(revealLines(line(52, 50), 0)).toEqual(['Player A finished with 52 goals, 2 goals above the benchmark of 50.']);
    expect(revealLines(line(49, 50), 0)).toEqual(['Player A finished with 49 goals, 1 goal below the benchmark of 50.']);
  });

  it('closest guess: reveals the total and the distance from the pick', () => {
    const question = closest(44, [38, 46, 54]);
    expect(revealLines(question, 1)).toEqual(['Player A finished with 44 goals.', 'Your pick, 46, was the closest: off by 2.']);
    expect(revealLines(question, 2)).toEqual(['Player A finished with 44 goals.', 'Your pick, 54, was off by 10. The closest was 46, off by 2.']);
    expect(revealLines(closest(46, [38, 46, 54]), 1)[1]).toBe('Your pick, 46, was the closest: exactly right.');
    expect(revealLines(closest(46, [38, 46, 54]), 0)[1]).toBe('Your pick, 38, was off by 8. The closest was 46, exactly right.');
  });

  it('says when a total is combined across teams', () => {
    expect(combinedNote({ id: 'A', name: 'Player A', value: 77, teams: ['PIT', 'CAR'], combined: true })).toBe('Player A’s total is combined across PIT and CAR.');
    expect(combinedNote({ id: 'A', name: 'Player A', value: 77, combined: true })).toBe('Player A’s total is combined across more than one team.');
    expect(combinedNote({ id: 'A', name: 'Player A', value: 77, teams: ['PIT'] })).toBeNull();
    const traded = { ...line(77, 70), subject: { id: 'A', name: 'Player A', value: 77, teams: ['PIT', 'CAR'], combined: true as const } };
    expect(revealLines(traded, 0).at(-1)).toMatch(/combined across PIT and CAR/);
  });

  it('never relies on color for the verdict', () => {
    expect(verdictLine(true)).toBe('Correct');
    expect(verdictLine(false)).toBe('Not this time');
  });
});
