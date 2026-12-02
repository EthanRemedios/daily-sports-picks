import { beforeEach, describe, expect, it } from 'vitest';
import { closeCall, kickerLine, standingLine } from '../../src/copy';
import {
  BULLSEYE_POINTS,
  CLOSEST_MAX_PLAYERS,
  CLOSEST_MIN_PLAYERS,
  GUESS_LIMIT,
  allIn,
  champions,
  guesser,
  judgeGuesses,
  judgeRound,
  lastRound,
  lockGuess,
  newClosest,
  nextRound,
  parseGuess,
  pickPrompt,
  promptsFrom,
  standings,
} from '../../src/modes/closest';
import { MAX_WRONG_GUESSES, askClue, guessPlayer, mysteryRecord, newMystery, resumeMystery, saveMystery } from '../../src/modes/mystery';
import { allPacksProgress, finishSet, nextSet, packKey, packProgress, setRecord } from '../../src/modes/packs';
import { answerStreak, advanceStreak, newStreak, resumeStreak } from '../../src/modes/streak';
import { DAILY_MODES, MODES, MODE_NAME, PACKS_SEARCH, isDailyMode, modeSearch, packChallengeUrl, packSearch, parseRoute } from '../../src/router';
import { addDays } from '../../src/shared/dates';
import type { MysteryPlayer } from '../../src/shared/extras';
import { factKeysOf, subjectsOf } from '../../src/shared/keys';
import { PACKS, PACK_SETS, PACK_SET_SIZE, SPECIAL_SIZE, packById, packForDay, packSets, specialQuestions, specialSets, weekdayOf } from '../../src/shared/packs';
import type { Question } from '../../src/shared/types';
import { bustShareText, cutsShareText, nameplateShareText, packShareText, rankShareText, specialShareText, squadsShareText } from '../../src/share';
import { ADVANCE_GUARD_MS, advance, answer, isFinished, newSitting, results, score } from '../../src/state';
import { store } from '../../src/store';
import { closest, line, more } from '../helpers/questions';

const TODAY = '2026-12-02';

/** A pool shaped like the real one: every league and stat, a spread of seasons, distinct players. */
function pool(perStat = 24): Question[] {
  const stats: Array<['nhl' | 'nba' | 'nfl', string]> = [
    ['nhl', 'goals'],
    ['nhl', 'assists'],
    ['nhl', 'points'],
    ['nba', 'points'],
    ['nba', 'assists'],
    ['nba', 'threes'],
    ['nfl', 'passing_yards'],
    ['nfl', 'rushing_yards'],
    ['nfl', 'receiving_tds'],
  ];
  const out: Question[] = [];
  stats.forEach(([league, stat], s) => {
    for (let i = 0; i < perStat; i += 1) {
      const n = out.length + 1;
      const id = `arcade:t:${String(n).padStart(3, '0')}`;
      const season = 2008 + ((i * 5 + s) % 19);
      const shared = { id, league, stat, unit: stat, season, seasonLabel: String(season), key: `k${n}` };
      if (i % 3 === 0) out.push({ ...more(60 + i, 40), ...shared, a: { id: `a${n}`, name: `A${n}`, value: 60 + i }, b: { id: `b${n}`, name: `B${n}`, value: 40 } });
      else if (i % 3 === 1) out.push({ ...line(60 + i, 50), ...shared, subject: { id: `s${n}`, name: `S${n}`, value: 60 + i } });
      else out.push({ ...closest(41, [40, 50, 60]), ...shared, subject: { id: `c${n}`, name: `C${n}`, value: 41 } });
    }
  });
  return out;
}

describe('themed packs', () => {
  const questions = pool(32);

  it('gives every weekday exactly one pack', () => {
    expect(PACKS).toHaveLength(7);
    expect(PACKS.map((pack) => pack.weekday).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(new Set(PACKS.map((pack) => pack.id)).size).toBe(7);
    for (const pack of PACKS) expect(pack.id).toMatch(/^[a-z0-9-]{1,32}$/);
    expect(packById('gunslingers')?.name).toBe('Gunslingers');
    expect(packById('nope')).toBeNull();
    expect(packById(null)).toBeNull();
  });

  it('knows the weekday of a date by the UTC calendar', () => {
    // 2026-12-02 is a Wednesday.
    expect(weekdayOf('2026-12-02')).toBe(3);
    expect(weekdayOf('2026-12-06')).toBe(0);
    expect(weekdayOf('1970-01-01')).toBe(4);
    expect(packForDay('2026-12-02').id).toBe('snipers');
    expect(packForDay('2026-12-07').id).toBe('gunslingers');
    const week = Array.from({ length: 7 }, (_, i) => packForDay(addDays('2026-12-01', i)).id);
    expect(new Set(week).size).toBe(7);
  });

  it('only takes questions on its theme', () => {
    const by = (id: string): Question[] => questions.filter((question) => packById(id)!.match(question));
    expect(by('gunslingers').every((question) => question.league === 'nfl' && question.stat === 'passing_yards')).toBe(true);
    expect(by('dime-time').every((question) => question.stat === 'assists')).toBe(true);
    expect(by('throwback').every((question) => question.season <= 2013)).toBe(true);
    expect(by('new-school').every((question) => question.season >= 2024)).toBe(true);
    expect(by('football-sunday').every((question) => question.league === 'nfl' && question.stat !== 'passing_yards')).toBe(true);
    for (const pack of PACKS) expect(by(pack.id).length, pack.id).toBeGreaterThan(0);
  });

  it('splits a pack into the same sets for everyone, with no question or player twice', () => {
    for (const pack of PACKS) {
      const sets = packSets(questions, 'v1', pack);
      expect(sets, pack.id).toHaveLength(PACK_SETS);
      expect(packSets([...questions].reverse(), 'v1', pack)).toEqual(sets);
      const ids = sets.flat().map((question) => question.id);
      expect(new Set(ids).size).toBe(PACK_SETS * PACK_SET_SIZE);
      for (const set of sets) {
        expect(set).toHaveLength(PACK_SET_SIZE);
        expect(set.every((question) => pack.match(question))).toBe(true);
        const players = set.flatMap((question) => subjectsOf(question).map((subject) => subject.id));
        expect(new Set(players).size).toBe(players.length);
      }
    }
    expect(packSets(questions, 'v2', PACKS[0]!)).not.toEqual(packSets(questions, 'v1', PACKS[0]!));
  });

  it('comes up short rather than padding when the pool cannot fill a pack', () => {
    const thin = questions.filter((question) => question.stat === 'passing_yards').slice(0, 12);
    expect(packSets(thin, 'v1', packById('gunslingers')!)).toHaveLength(2);
    expect(packSets([], 'v1', packById('gunslingers')!)).toEqual([]);
  });

  it('never puts the same player twice in a set even when the pool repeats him', () => {
    const repeated = questions
      .filter((question) => question.stat === 'passing_yards')
      .map((question, i) => (question.mechanic === 'line' ? { ...question, subject: { ...question.subject, id: `same-${i % 2}` } } : question));
    for (const set of packSets(repeated, 'v1', packById('gunslingers')!)) {
      const players = set.flatMap((question) => subjectsOf(question).map((subject) => subject.id));
      expect(new Set(players).size).toBe(players.length);
    }
  });
});

describe('the day’s special', () => {
  const questions = pool(32);

  it('is five questions on the weekday’s theme, the same for everyone', () => {
    const special = specialQuestions(questions, 'v1', TODAY);
    expect(special.pack.id).toBe('snipers');
    expect(special.questions).toHaveLength(SPECIAL_SIZE);
    expect(special.questions.every((question) => special.pack.match(question))).toBe(true);
    expect(specialQuestions([...questions].reverse(), 'v1', TODAY)).toEqual(special);
    const players = special.questions.flatMap((question) => subjectsOf(question).map((subject) => subject.id));
    expect(new Set(players).size).toBe(players.length);
  });

  it('gives each week its own set, and never uses a question for two different packs', () => {
    const everywhere = new Set<string>();
    for (const pack of PACKS) {
      const { sets, spare } = specialSets(questions, 'v1', pack);
      expect(sets.length, pack.id).toBeGreaterThanOrEqual(2);
      for (const question of [...sets.flat(), ...spare]) {
        expect(pack.match(question), pack.id).toBe(true);
        expect(everywhere.has(question.id), question.id).toBe(false);
        everywhere.add(question.id);
      }
      // One pass through the pack's sets: a week each, nothing twice.
      const first = PACKS.indexOf(pack);
      const start = addDays('2026-12-06', pack.weekday);
      const seen = new Set<string>();
      for (let week = 0; week < sets.length; week += 1) {
        const special = specialQuestions(questions, 'v1', addDays(start, week * 7));
        expect(special.pack.id, `${first}`).toBe(pack.id);
        for (const question of special.questions) {
          expect(seen.has(question.id), `${pack.id} week ${week + 1}`).toBe(false);
          seen.add(question.id);
        }
      }
      expect(seen.size).toBe(sets.length * SPECIAL_SIZE);
    }
    // every question in the pool belongs to exactly one pack's specials
    expect(everywhere.size).toBe(questions.length);
  });

  it('never shows a total that is in the same day’s rounds', () => {
    const plain = specialQuestions(questions, 'v1', TODAY);
    const exclude = new Set(plain.questions.slice(0, 2).flatMap(factKeysOf));
    const special = specialQuestions(questions, 'v1', TODAY, exclude);
    expect(special.questions).toHaveLength(SPECIAL_SIZE);
    expect(special.questions.some((question) => factKeysOf(question).some((key) => exclude.has(key)))).toBe(false);
    // what could be kept, was
    for (const kept of plain.questions.slice(2)) expect(special.questions).toContain(kept);
  });

  it('comes back empty rather than throwing when a pack has no questions', () => {
    expect(specialQuestions([], 'v1', TODAY).questions).toEqual([]);
  });
});

describe('progress through the packs', () => {
  beforeEach(() => store.erase());
  const pack = packById('throwback')!;

  it('keeps the best score per set, per version of the pool', () => {
    expect(packProgress('v1', pack)).toEqual({ best: [null, null, null, null, null, null], played: 0, perfect: 0 });
    expect(finishSet('v1', pack, 0, 3)).toBe(false);
    expect(finishSet('v1', pack, 0, 2)).toBe(false);
    expect(finishSet('v1', pack, 0, 5)).toBe(true);
    finishSet('v1', pack, 2, 0);
    expect(packProgress('v1', pack)).toEqual({ best: [5, null, 0, null, null, null], played: 2, perfect: 1 });
    // a new pool starts the packs fresh
    expect(packProgress('v2', pack).played).toBe(0);
    expect(packKey('v1', 'throwback')).not.toBe(packKey('v2', 'throwback'));
    expect(setRecord('v1', 'throwback', 0)).not.toBe(setRecord('v1', 'throwback', 1));
    expect(allPacksProgress('v1')).toEqual({ played: 2, perfect: 1, total: PACKS.length * PACK_SETS });
  });

  it('finds the next set not played, wrapping round, and none once the pack is done', () => {
    expect(nextSet('v1', pack, 0)).toBe(1);
    finishSet('v1', pack, 1, 4);
    expect(nextSet('v1', pack, 0)).toBe(2);
    expect(nextSet('v1', pack, 5)).toBe(0);
    for (let set = 0; set < PACK_SETS; set += 1) finishSet('v1', pack, set, 1);
    expect(nextSet('v1', pack, 0)).toBeNull();
  });

  it('does not count a pack towards the streak', () => {
    finishSet('v1', pack, 0, 5);
    expect(store.streak(TODAY).current).toBe(0);
  });
});

describe('a sitting of questions', () => {
  const questions = [more(60, 40), line(60, 50), closest(41, [40, 50, 60])];

  it('is answered and advanced like a round, and scored the same way', () => {
    const sitting = newSitting(questions);
    expect(answer(sitting, 0, 1000)).toBe(true);
    expect(answer(sitting, 1, 1000)).toBe(false);
    expect(advance(sitting, 1000 + ADVANCE_GUARD_MS - 1)).toBe(false);
    expect(advance(sitting, 1000 + ADVANCE_GUARD_MS)).toBe(true);
    answer(sitting, 1, 5000);
    advance(sitting, 9000);
    answer(sitting, 0, 9000);
    expect(isFinished(sitting)).toBe(false);
    advance(sitting, 12_000);
    expect(isFinished(sitting)).toBe(true);
    expect(results(sitting)).toEqual([true, false, true]);
    expect(score(sitting)).toBe(2);
  });

  it('carries on after the answers already given, dropping any that do not fit', () => {
    expect(newSitting(questions, [0, 1]).index).toBe(2);
    expect(newSitting(questions, [0, 5, 0]).answers).toEqual([0]);
    expect(newSitting(questions, [0, 1, 2, 0, 0]).answers).toEqual([0, 1, 2]);
    expect(isFinished(newSitting(questions, [0, 1, 2]))).toBe(true);
    expect(newSitting(questions, [1.5]).answers).toEqual([]);
  });
});

describe('Closest Wins', () => {
  const prompts = promptsFrom(pool(6));
  const fixed = (...values: number[]): (() => number) => {
    let at = 0;
    return () => values[at++ % values.length] as number;
  };

  it('offers every total in the pool once, whichever kind of question it came from', () => {
    // per stat: two pairs (four totals), two lines, two closest = eight totals
    expect(prompts).toHaveLength(9 * 8);
    expect(new Set(prompts.map((prompt) => prompt.key)).size).toBe(prompts.length);
    expect(promptsFrom([...pool(6)].reverse())).toEqual(prompts);
    expect(promptsFrom([more(60, 40), more(60, 40)])).toHaveLength(2);
  });

  it('picks within the category and avoids what has been asked until everything has come up', () => {
    const nfl = prompts.filter((prompt) => prompt.league === 'nfl');
    expect(pickPrompt(prompts, 'nfl', new Set(), () => 0).league).toBe('nfl');
    const used = new Set(nfl.slice(0, -1).map((prompt) => prompt.key));
    expect(pickPrompt(prompts, 'nfl', used, () => 0.99).key).toBe(nfl.at(-1)!.key);
    // all used: anything in the category again
    expect(pickPrompt(prompts, 'nfl', new Set(nfl.map((prompt) => prompt.key)), () => 0).league).toBe('nfl');
    expect(() => pickPrompt([], 'any', new Set())).toThrow();
    expect(pickPrompt(prompts, 'any', new Set(), () => 1)).toBe(prompts.at(-1));
  });

  it('reads a typed number, with or without separators, and turns down anything else', () => {
    expect(parseGuess('1250')).toBe(1250);
    expect(parseGuess(' 1,250 ')).toBe(1250);
    expect(parseGuess('1 250')).toBe(1250);
    expect(parseGuess('0')).toBe(0);
    expect(parseGuess('')).toBeNull();
    expect(parseGuess('abc')).toBeNull();
    expect(parseGuess('-5')).toBeNull();
    expect(parseGuess('12.5')).toBeNull();
    expect(parseGuess('1e3')).toBeNull();
    expect(parseGuess(String(GUESS_LIMIT))).toBe(GUESS_LIMIT);
    expect(parseGuess(String(GUESS_LIMIT + 1))).toBeNull();
  });

  it('gives the round to the nearest guess, above or below', () => {
    expect(judgeGuesses(40, [20, 45, 70])).toEqual({ off: [20, 5, 30], winners: [1], points: 1, order: [1, 0, 2] });
    expect(judgeGuesses(40, [36, 50]).winners).toEqual([0]);
  });

  it('shares the round between equally near guesses, and pays double for an exact one', () => {
    expect(judgeGuesses(40, [35, 45, 60])).toMatchObject({ winners: [0, 1], points: 1, order: [0, 1, 2] });
    expect(judgeGuesses(40, [40, 41])).toMatchObject({ winners: [0], points: BULLSEYE_POINTS });
    expect(judgeGuesses(40, [40, 40, 39])).toMatchObject({ winners: [0, 1], points: BULLSEYE_POINTS });
  });

  it('takes guesses one seat at a time and judges only when everyone is in', () => {
    const game = newClosest(['Ana', 'Bo', 'Cy'], 3, 'any', prompts, new Set(), fixed(0));
    expect(game.used.has(game.prompt.key)).toBe(true);
    expect(guesser(game)).toBe(0);
    expect(lockGuess(game, null)).toBe(false);
    expect(lockGuess(game, -1)).toBe(false);
    expect(lockGuess(game, 1.5)).toBe(false);
    expect(lockGuess(game, 10)).toBe(true);
    expect(guesser(game)).toBe(1);
    expect(judgeRound(game)).toBeNull();
    lockGuess(game, game.prompt.subject.value);
    lockGuess(game, 99_000);
    expect(allIn(game)).toBe(true);
    expect(lockGuess(game, 5)).toBe(false);
    const verdict = judgeRound(game)!;
    expect(verdict.winners).toEqual([1]);
    expect(game.scores).toEqual([0, BULLSEYE_POINTS, 0]);
    // judging again never pays twice
    judgeRound(game);
    expect(game.scores).toEqual([0, BULLSEYE_POINTS, 0]);
  });

  it('moves the first guess round the table each round and never repeats a total in a sitting', () => {
    const used = new Set<string>();
    const game = newClosest(['Ana', 'Bo', 'Cy'], 3, 'nhl', prompts, used, fixed(0));
    const asked = [game.prompt.key];
    expect(game.turns).toEqual([0, 1, 2]);
    expect(nextRound(game, prompts)).toBe(false);
    for (const seat of game.turns) lockGuess(game, seat);
    judgeRound(game);
    expect(nextRound(game, prompts, fixed(0))).toBe(true);
    expect(game.turns).toEqual([1, 2, 0]);
    expect(guesser(game)).toBe(1);
    expect(game.guesses).toEqual([null, null, null]);
    asked.push(game.prompt.key);
    for (let i = 0; i < 3; i += 1) lockGuess(game, i);
    judgeRound(game);
    expect(lastRound(game)).toBe(false);
    nextRound(game, prompts, fixed(0));
    asked.push(game.prompt.key);
    expect(game.turns).toEqual([2, 0, 1]);
    expect(lastRound(game)).toBe(true);
    for (let i = 0; i < 3; i += 1) lockGuess(game, i);
    judgeRound(game);
    expect(nextRound(game, prompts)).toBe(false);
    expect(new Set(asked).size).toBe(3);
    expect(game.prompt.league).toBe('nhl');
    expect(used.size).toBe(3);
  });

  it('ranks the table, sharing places and the win on equal scores', () => {
    const game = newClosest(['Ana', 'Bo', 'Cy', 'Di'], 3, 'any', prompts, new Set(), fixed(0));
    game.scores = [2, 3, 2, 0];
    expect(standings(game)).toEqual([
      { seat: 1, score: 3, place: 1 },
      { seat: 0, score: 2, place: 2 },
      { seat: 2, score: 2, place: 2 },
      { seat: 3, score: 0, place: 4 },
    ]);
    expect(champions(game)).toEqual([1]);
    game.scores = [3, 3, 1, 0];
    expect(champions(game)).toEqual([0, 1]);
  });

  it('needs two to six players', () => {
    expect(CLOSEST_MIN_PLAYERS).toBe(2);
    expect(CLOSEST_MAX_PLAYERS).toBe(6);
    expect(() => newClosest(['Solo'], 3, 'any', prompts, new Set())).toThrow();
    expect(() => newClosest(['1', '2', '3', '4', '5', '6', '7'], 3, 'any', prompts, new Set())).toThrow();
  });
});

describe('what a reveal adds once the answer is out', () => {
  const placed = (place: number, tied = false) => ({ id: 'A', name: 'Player A', value: 52, place, ...(tied ? { tied: true as const } : {}) });

  it('says where a top-ten total stood that season, and nothing for a lower one', () => {
    expect(kickerLine({ ...line(52, 50), subject: placed(1) })).toBe('That was the most goals in the NHL that season.');
    expect(kickerLine({ ...line(52, 50), subject: placed(3) })).toBe('That was the 3rd-most goals in the NHL that season.');
    expect(kickerLine({ ...closest(52), subject: placed(2, true) })).toBe('That tied for the 2nd-most goals in the NHL that season.');
    expect(kickerLine({ ...line(52, 50), subject: placed(11) })).toBeNull();
    expect(kickerLine(line(52, 50))).toBeNull();
  });

  it('names the players when two are compared, and counts NFL places within the position', () => {
    const pair = { ...more(69, 57), a: { id: 'A', name: 'Player A', value: 69, place: 2 }, b: { id: 'B', name: 'Player B', value: 57, place: 9, tied: true as const } };
    expect(kickerLine(pair)).toBe('Player A had the 2nd-most goals in the NHL that season. Player B tied for the 9th-most goals in the NHL.');
    expect(kickerLine({ ...pair, b: { ...pair.b, place: 14 } })).toBe('Player A had the 2nd-most goals in the NHL that season.');
    expect(kickerLine({ ...pair, a: { ...pair.a, place: 30 }, b: { ...pair.b, place: 40 } })).toBeNull();
    expect(standingLine('nfl', 'rushing_yards', placed(4))).toBe('That was the 4th-most rushing yards among running backs that season.');
    expect(standingLine('nfl', 'receiving_tds', placed(1, true))).toBe('That tied for the most receiving touchdowns among wide receivers and tight ends that season.');
    expect(standingLine('nfl', 'passing_yards', placed(5))).toBe('That was the 5th-most passing yards in the NFL that season.');
  });

  it('tags a result decided by very little, and a guess that was exactly right', () => {
    expect(closeCall(more(69, 68), 0)).toBe('Photo finish');
    expect(closeCall(more(69, 57), 0)).toBeNull();
    expect(closeCall(line(51, 50), 0)).toBe('Right at the line');
    expect(closeCall(line(60, 50), 0)).toBeNull();
    expect(closeCall(closest(46, [38, 46, 54]), 1)).toBe('Bullseye');
    expect(closeCall(closest(46, [38, 46, 54]), 0)).toBeNull();
    expect(closeCall(closest(44, [38, 46, 54]), 1)).toBeNull();
  });
});

describe('links to the new games', () => {
  it('knows every mode by name', () => {
    expect(DAILY_MODES).toEqual(['cuts', 'squads', 'rank', 'bust', 'nameplate']);
    for (const mode of MODES) expect(MODE_NAME[mode].length).toBeGreaterThan(0);
    expect(isDailyMode('squads')).toBe(true);
    expect(isDailyMode('streak')).toBe(false);
  });

  it('dates the daily games and the special, and leaves party games and packs undated', () => {
    expect(modeSearch('cuts', '2026-12-01')).toBe('?mode=cuts&day=2026-12-01');
    expect(modeSearch('special', '2026-12-01')).toBe('?mode=special&day=2026-12-01');
    expect(modeSearch('closest', '2026-12-01')).toBe('?mode=closest');
    expect(packSearch('throwback')).toBe('?mode=pack&pack=throwback');
    expect(packSearch('throwback', 3)).toBe('?mode=pack&pack=throwback&set=3');
    expect(packChallengeUrl('https://example.com/game/?day=2026-12-01#how', 'throwback', 2)).toBe('https://example.com/game/?mode=pack&pack=throwback&set=2');
    expect(PACKS_SEARCH).toBe('?view=packs');
  });

  it('reads them back', () => {
    expect(parseRoute('?mode=nameplate', TODAY)).toEqual({ view: 'mode', mode: 'nameplate', day: TODAY, pinned: false, league: null, pack: null, set: null });
    expect(parseRoute('?mode=bust&day=2026-12-01', TODAY)).toMatchObject({ mode: 'bust', day: '2026-12-01', pinned: true });
    expect(parseRoute('?mode=pack&pack=throwback&set=3', TODAY)).toMatchObject({ mode: 'pack', pack: 'throwback', set: 3 });
    expect(parseRoute('?mode=pack&pack=throwback', TODAY)).toMatchObject({ mode: 'pack', pack: 'throwback', set: null });
    expect(parseRoute('?mode=pack&pack=Not%20OK&set=0', TODAY)).toMatchObject({ mode: 'pack', pack: null, set: null });
    expect(parseRoute('?mode=pack&pack=throwback&set=abc', TODAY)).toMatchObject({ set: null });
    // a set only means something for a pack
    expect(parseRoute('?mode=cuts&pack=throwback&set=2', TODAY)).toMatchObject({ mode: 'cuts', pack: null, set: null });
    expect(parseRoute('?view=records', TODAY)).toEqual({ view: 'records' });
    expect(parseRoute('?view=packs', TODAY)).toEqual({ view: 'packs' });
    expect(parseRoute('?mode=hopscotch', TODAY)).toEqual({ view: 'invalid', reason: 'mode', value: 'hopscotch' });
  });
});

describe('what the new games share', () => {
  const url = 'https://example.com/?x';

  it('never gives an answer away', () => {
    const cuts = cutsShareText(TODAY, [{ league: 'NHL', place: null }, { league: 'NBA', place: 6 }, { league: 'NFL', place: 10 }], 160, url);
    expect(cuts.split('\n')).toEqual(['Daily Sports Picks: Deep Cuts', 'Wed, Dec 2, 2026', '⛏️ NHL ✖️ · NBA #6 · NFL #10 · 160 points', url]);
    const squads = squadsShareText(TODAY, [[0, 0, 0, 1], [0, 0, 0, 0], [1, 1, 1, 1], [2, 2, 2, 2], [3, 3, 3, 3]], 4, 1, url);
    expect(squads.split('\n')).toEqual(['Daily Sports Picks: Squads', 'Wed, Dec 2, 2026', '🟦🟦🟦🟩', '🟦🟦🟦🟦', '🟩🟩🟩🟩', '🟧🟧🟧🟧', '🟪🟪🟪🟪', 'Solved with 1 mistake', url]);
    expect(squadsShareText(TODAY, [], 2, 4, url)).toContain('2 of 4 groups');
    expect(rankShareText(TODAY, [true, false, true, true, false], url)).toContain('🟩⬛🟩🟩⬛ 3/5');
    expect(bustShareText(TODAY, '1,835', '4,099', 2, false, url)).toContain('🎯 1,835 of 4,099 with 2 cards');
    expect(bustShareText(TODAY, '4,500', '4,099', 4, true, url)).toContain('💥 Bust at 4,500 of 4,099');
    const plate = nameplateShareText(TODAY, [['none', 'name', 'place'], ['place', 'place', 'place']], true, 6, url);
    expect(plate.split('\n')).toEqual(['Daily Sports Picks: Nameplate', 'Wed, Dec 2, 2026', '⬛🟨🟩', '🟩🟩🟩', '2/6', url]);
    expect(nameplateShareText(TODAY, [['none']], false, 6, url)).toContain('X/6');
  });

  it('names the pack for a special and a set', () => {
    expect(specialShareText(TODAY, 'Snipers', [true, true, false, true, true], url).split('\n')).toEqual(['Daily Sports Picks: Snipers special', 'Wed, Dec 2, 2026', '🟩🟩⬛🟩🟩 4/5', url]);
    expect(packShareText('Throwback', 3, [true, false, false, false, true], url).split('\n')).toEqual(['Daily Sports Picks: Throwback, set 3', '🟩⬛⬛⬛🟩 2/5', url]);
  });
});

describe('arcade runs that are saved', () => {
  const deck = [more(60, 40), line(60, 50), closest(41, [40, 50, 60]), more(70, 40)];

  it('replays a Sudden Death run from its answers, ending it again if it had ended', () => {
    const live = newStreak(TODAY, deck, false);
    answerStreak(live, 0, 0);
    advanceStreak(live, ADVANCE_GUARD_MS);
    answerStreak(live, 0, 1000);
    expect(live.answers).toEqual([0, 0]);

    const resumed = newStreak(TODAY, deck, false);
    resumeStreak(resumed, live.answers);
    expect(resumed.streak).toBe(2);
    expect(resumed.index).toBe(2);
    expect(resumed.over).toBe(false);
    expect(resumed.revealed).toBe(false);

    const ended = newStreak(TODAY, deck, false);
    resumeStreak(ended, [0, 1, 0, 0]);
    expect(ended.over).toBe(true);
    expect(ended.missed).toBe(true);
    expect(ended.streak).toBe(1);
    expect(ended.answers).toEqual([0, 1]);

    const odd = newStreak(TODAY, deck, false);
    resumeStreak(odd, [0, 7, 0]);
    expect(odd.streak).toBe(1);
    expect(odd.over).toBe(false);
  });

  it('puts a Mystery Player game back, but never onto a different player', () => {
    const player = { id: 'p1', name: 'Player One' } as MysteryPlayer;
    const game = newMystery('nba', TODAY, player, false);
    askClue(game, 'position');
    guessPlayer(game, 'x', 'Wrong Guy');
    const saved = saveMystery(game);
    expect(saved).toEqual({ player: 'p1', asked: ['position'], wrong: ['Wrong Guy'], status: 'playing' });

    const resumed = newMystery('nba', TODAY, player, false);
    resumeMystery(resumed, saved);
    expect(resumed.asked).toEqual(['position']);
    expect(resumed.wrong).toEqual(['Wrong Guy']);
    expect(resumed.status).toBe('playing');

    const other = newMystery('nba', TODAY, { id: 'p2', name: 'Player Two' } as MysteryPlayer, false);
    resumeMystery(other, saved);
    expect(other.asked).toEqual([]);

    const solved = newMystery('nba', TODAY, player, false);
    resumeMystery(solved, { ...saved, status: 'solved' });
    expect(solved.status).toBe('solved');

    const junk = newMystery('nba', TODAY, player, false);
    resumeMystery(junk, { player: 'p1', asked: ['position', 'position', 'nonsense'], wrong: ['a', 'b', 'c', 'd', 'e', 'f', 'Player One'], status: 'whatever' });
    expect(junk.asked).toEqual(['position']);
    expect(junk.wrong).toHaveLength(MAX_WRONG_GUESSES);
    expect(junk.status).toBe('lost');
    resumeMystery(junk, null);
    expect(mysteryRecord('nba')).toBe('mystery:nba');
  });
});
