import { describe, expect, it } from 'vitest';
import { buildDeck, deckSeed, factsShown } from '../../src/modes/deck';
import { HOLD_MS, MAX_PLAYERS, MIN_PLAYERS, cardFor, cleanNames, deal, groupWins, maxImposters, setupProblems, type PartySetup } from '../../src/modes/imposter';
import { CLUES, MAX_WRONG_GUESSES, SOLVED_FLOOR, START_POINTS, askClue, clueText, dailyMystery, finalPoints, foldName, giveUp, guessPlayer, newMystery, pointsLeft, searchNames } from '../../src/modes/mystery';
import { blitzTier, mysteryTier, roundTier, streakTier } from '../../src/modes/tiers';
import type { MysteryPlayer, PartyWord } from '../../src/shared/extras';
import { rngFor } from '../../src/shared/rng';
import type { Question } from '../../src/shared/types';
import { closest, line, more } from '../helpers/questions';

/** A small pool of distinct hand-made questions. Choice 0 is correct for every one of them. */
function pool(size: number): Question[] {
  return Array.from({ length: size }, (_, i): Question => {
    const id = `arcade:t:${String(i + 1).padStart(3, '0')}`;
    if (i % 3 === 0) return { ...more(60 + i, 40), id, key: `k${i}`, a: { id: `a${i}`, name: `A${i}`, value: 60 + i }, b: { id: `b${i}`, name: `B${i}`, value: 40 } };
    if (i % 3 === 1) return { ...line(60 + i, 50), id, key: `k${i}`, subject: { id: `s${i}`, name: `S${i}`, value: 60 + i } };
    return { ...closest(41, [40, 50, 60]), id, key: `k${i}`, subject: { id: `c${i}`, name: `C${i}`, value: 41 } };
  });
}

describe('dealing an arcade deck', () => {
  const questions = pool(30);

  it('gives everyone the same deck for the same day, and a different one the next day', () => {
    const today = buildDeck(questions, { seed: deckSeed('v1', 'streak', '2026-12-01') });
    expect(buildDeck([...questions].reverse(), { seed: deckSeed('v1', 'streak', '2026-12-01') })).toEqual(today);
    expect(today.map((question) => question.id).sort()).toEqual(questions.map((question) => question.id).sort());
    expect(buildDeck(questions, { seed: deckSeed('v1', 'streak', '2026-12-02') })).not.toEqual(today);
    expect(buildDeck(questions, { seed: deckSeed('v1', 'blitz', '2026-12-01') })).not.toEqual(today);
    expect(buildDeck(questions, { seed: deckSeed('v2', 'streak', '2026-12-01') })).not.toEqual(today);
  });

  it('leaves out closest-guess questions for Blitz', () => {
    const deck = buildDeck(questions, { seed: 's', twoChoiceOnly: true });
    expect(deck).toHaveLength(20);
    expect(deck.every((question) => question.mechanic !== 'closest')).toBe(true);
  });

  it('never deals a total that is in that day\u2019s daily rounds', () => {
    const daily = [questions[0]!, questions[4]!];
    const exclude = factsShown(daily);
    const deck = buildDeck(questions, { seed: 's', exclude });
    expect(deck).toHaveLength(28);
    expect(deck.some((question) => daily.includes(question))).toBe(false);
    // a pair is left out if either of its two totals is in the daily rounds
    const pair = questions[3]!;
    const single = factsShown([pair]);
    expect(buildDeck(questions, { seed: 's', exclude: new Set([[...single][1]!]) })).not.toContain(pair);
  });
});

describe('Mystery Player', () => {
  const player: MysteryPlayer = {
    id: 'p1',
    name: 'Test Player',
    initials: 'T. P.',
    position: 'Forward',
    first: '2012–13',
    last: '2020–21',
    seasons: 9,
    teams: ['Washington Capitals'],
    teamsNote: 'all',
    best: { season: '2014–15', line: [{ stat: 'assists', value: 60 }, { stat: 'points', value: 78 }] },
    leads: [{ stat: 'assists', times: 1 }],
    source: 'test',
  };
  const other: MysteryPlayer = { ...player, id: 'p2', name: 'Other Player', leads: [], seasons: 1, last: '2012–13' };

  it('picks the same player for everyone on a day and cycles through the whole list', () => {
    const data = { names: [], players: [player, other, { ...player, id: 'p3' }] };
    expect(dailyMystery(data, '2026-12-01', '2026-12-01').id).toBe('p1');
    expect(dailyMystery(data, '2026-12-02', '2026-12-01').id).toBe('p2');
    expect(dailyMystery(data, '2026-12-03', '2026-12-01').id).toBe('p3');
    expect(dailyMystery(data, '2026-12-04', '2026-12-01').id).toBe('p1');
    expect(() => dailyMystery({ names: [], players: [] }, '2026-12-01', '2026-12-01')).toThrow();
  });

  it('passes the turn on when the day’s player is in that day’s daily rounds', () => {
    const players = Array.from({ length: 6 }, (_, i) => ({ ...player, id: `p${i + 1}`, name: `Player ${i + 1}` }));
    const six = { names: players.map(({ id, name }) => ({ id, name })), players };
    // p1's turn, but he is in the rounds: the player half a cycle away stands in
    expect(dailyMystery(six, '2026-12-01', '2026-12-01', new Set(['p1'])).id).toBe('p4');
    // and if he is in the rounds too, the next one after him
    expect(dailyMystery(six, '2026-12-01', '2026-12-01', new Set(['p1', 'p4'])).id).toBe('p5');
    // other days are untouched, so the fixed order carries on
    expect(dailyMystery(six, '2026-12-02', '2026-12-01', new Set(['p1'])).id).toBe('p2');
    // players from the rounds who are not up today change nothing
    expect(dailyMystery(six, '2026-12-01', '2026-12-01', new Set(['p3'])).id).toBe('p1');
    // if everyone is somehow in the rounds, the turn stays where it was rather than failing
    expect(dailyMystery(six, '2026-12-01', '2026-12-01', new Set(players.map((player) => player.id))).id).toBe('p1');
  });

  it('spends points on questions and wrong guesses, and always pays something for the right name', () => {
    const game = newMystery('nhl', '2026-12-01', player, false);
    expect(pointsLeft(game)).toBe(START_POINTS);
    expect(askClue(game, 'position')).toBe(true);
    expect(askClue(game, 'position')).toBe(false); // asking twice costs nothing more
    expect(pointsLeft(game)).toBe(90);
    expect(guessPlayer(game, 'p2', 'Other Player')).toBe('wrong');
    expect(guessPlayer(game, 'p2', 'Other Player')).toBe('repeat');
    expect(pointsLeft(game)).toBe(80);
    expect(guessPlayer(game, 'p1', 'Test Player')).toBe('solved');
    expect(finalPoints(game)).toBe(80);
    expect(guessPlayer(game, 'p2', 'Other Player')).toBe('ignored');
    expect(askClue(game, 'teams')).toBe(false);

    const allClues = newMystery('nhl', '2026-12-01', player, false);
    for (const clue of CLUES) askClue(allClues, clue.id);
    expect(pointsLeft(allClues)).toBe(0);
    guessPlayer(allClues, 'p1', 'Test Player');
    expect(finalPoints(allClues)).toBe(SOLVED_FLOOR);
    expect(CLUES.reduce((sum, clue) => sum + clue.cost, 0)).toBe(START_POINTS);
  });

  it('ends after too many wrong guesses or when the player gives up', () => {
    const game = newMystery('nhl', '2026-12-01', player, false);
    for (let i = 1; i < MAX_WRONG_GUESSES; i += 1) expect(guessPlayer(game, `x${i}`, `Wrong ${i}`)).toBe('wrong');
    expect(guessPlayer(game, 'x9', 'Wrong 9')).toBe('lost');
    expect(game.status).toBe('lost');
    expect(finalPoints(game)).toBe(0);
    const quit = newMystery('nhl', '2026-12-01', player, false);
    giveUp(quit);
    expect(quit.status).toBe('lost');
    expect(finalPoints(quit)).toBe(0);
  });

  it('answers each question from the recorded values', () => {
    expect(clueText('nhl', player, 'position')).toBe('NHL forward.');
    expect(clueText('nhl', player, 'era')).toBe('He is among the leaders counted here in 9 seasons, from 2012–13 to 2020–21.');
    expect(clueText('nhl', other, 'era')).toBe('He is among the leaders counted here in one season, 2012–13.');
    expect(clueText('nhl', player, 'leads')).toBe('Yes. He led or tied for the lead of the league in assists 1 time.');
    expect(clueText('nhl', other, 'leads')).toBe('No. In those seasons he never led the league in goals, assists or points.');
    expect(clueText('nhl', player, 'best')).toBe('2014–15: 60 assists and 78 points.');
    expect(clueText('nhl', player, 'teams')).toBe('Washington Capitals.');
    expect(clueText('nba', { ...player, teams: ['Sacramento Kings', 'San Antonio Spurs'], teamsNote: 'some-split' }, 'teams')).toBe(
      'Sacramento Kings and San Antonio Spurs. At least one more season was split between teams.',
    );
    expect(clueText('nhl', player, 'initials')).toBe('T. P.');
    // NFL totals are kept per position, and the clue says so
    const back: MysteryPlayer = { ...player, position: 'Running back', teams: ['Panthers', '49ers'], teamsNote: 'season-end', best: { season: '2023', line: [{ stat: 'rushing_yards', value: 1459 }] }, leads: [{ stat: 'rushing_yards', times: 2 }] };
    expect(clueText('nfl', back, 'leads')).toBe('Yes. He led or tied for the lead of all running backs in rushing yards 2 times.');
    expect(clueText('nfl', { ...back, leads: [] }, 'leads')).toBe('No. In those seasons he never led all running backs in rushing yards.');
    expect(clueText('nfl', { ...back, position: 'Quarterback', leads: [] }, 'leads')).toBe('No. In those seasons he never led the league in passing yards.');
    expect(clueText('nfl', { ...back, position: 'Tight end', leads: [] }, 'leads')).toBe('No. In those seasons he never led all wide receivers and tight ends in receiving touchdowns.');
    expect(clueText('nfl', back, 'teams')).toBe('At the end of those seasons: Panthers and 49ers.');
    expect(clueText('nfl', back, 'best')).toBe('2023: 1,459 rushing yards.');
  });

  it('finds names as they are typed, ignoring accents, case and punctuation', () => {
    const names = ['Tim Stützle', "Ryan O'Reilly", 'Ryan Nugent-Hopkins', 'Sidney Crosby', 'Brayden Point', 'Zach Parise'].map((name, i) => ({ id: String(i), name }));
    expect(foldName('Tim Stützle')).toBe('tim stutzle');
    expect(foldName("Ja'Marr  Chase")).toBe('jamarr chase');
    expect(searchNames(names, 'stu').map((entry) => entry.name)).toEqual(['Tim Stützle']);
    expect(searchNames(names, 'ORE').map((entry) => entry.name)).toEqual(["Ryan O'Reilly"]);
    expect(searchNames(names, 'ryan').map((entry) => entry.name)).toEqual(["Ryan O'Reilly", 'Ryan Nugent-Hopkins']);
    expect(searchNames(names, 'ris').map((entry) => entry.name)).toEqual(['Zach Parise']); // inside a word
    expect(searchNames(names, 'r')).toEqual([]); // too short to mean anything
    expect(searchNames(names, 'zzz')).toEqual([]);
    expect(searchNames(names, 'r', 2)).toEqual([]);
    expect(searchNames(names, 'ry', 1)).toHaveLength(1);
  });
});

describe('Imposter', () => {
  const words: PartyWord[] = [
    { word: 'Sidney Crosby', hint: 'NHL forward', group: 'nhl' },
    { word: 'Toronto Maple Leafs', hint: 'NHL team', group: 'teams' },
    { word: 'Hat trick', hint: 'Hockey', group: 'talk' },
    { word: 'Slam dunk', hint: 'Basketball', group: 'talk' },
  ];
  const setup = (players: number, imposters: number, group: PartySetup['group'] = 'any'): PartySetup => ({
    names: Array.from({ length: players }, (_, i) => `P${i + 1}`),
    imposters,
    group,
  });

  it('plays with three to six people, and allows two imposters only from five', () => {
    expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([3, 6]);
    expect([3, 4, 5, 6].map(maxImposters)).toEqual([1, 1, 2, 2]);
    expect(setupProblems(setup(3, 1))).toEqual([]);
    expect(setupProblems(setup(6, 2))).toEqual([]);
    expect(setupProblems(setup(4, 2)).join()).toMatch(/at least 5 players/);
    expect(setupProblems(setup(2, 1)).join()).toMatch(/3 to 6/);
    expect(setupProblems(setup(7, 1)).join()).toMatch(/3 to 6/);
    expect(setupProblems(setup(5, 3)).join()).toMatch(/one or two/);
    expect(() => deal(setup(4, 2), words, new Set())).toThrow();
    expect(HOLD_MS).toBeGreaterThanOrEqual(250);
  });

  it('deals exactly the chosen number of imposters; they see the hint, everyone else sees the word', () => {
    for (const [players, imposters] of [[3, 1], [4, 1], [5, 1], [5, 2], [6, 1], [6, 2]] as const) {
      for (let round = 0; round < 40; round += 1) {
        const dealt = deal(setup(players, imposters), words, new Set(), rngFor('deal', players, imposters, round));
        expect(dealt.imposter).toHaveLength(players);
        expect(dealt.imposter.filter(Boolean)).toHaveLength(imposters);
        expect(dealt.starter).toBeGreaterThanOrEqual(0);
        expect(dealt.starter).toBeLessThan(players);
        dealt.imposter.forEach((isImposter, seat) => {
          const card = cardFor(dealt, seat);
          expect(card.imposter).toBe(isImposter);
          expect(card.text).toBe(isImposter ? dealt.word.hint : dealt.word.word);
          if (isImposter) expect(card.text).not.toContain(dealt.word.word);
        });
      }
    }
  });

  it('gives every seat a fair chance of being the imposter', () => {
    const counts = [0, 0, 0, 0];
    const random = rngFor('fairness');
    for (let i = 0; i < 4000; i += 1) counts[deal(setup(4, 1), words, new Set(), random).imposter.indexOf(true)]! += 1;
    for (const count of counts) expect(Math.abs(count - 1000)).toBeLessThan(120);
  });

  it('keeps to the chosen category and does not repeat a word until all have been played', () => {
    const random = rngFor('words');
    for (let i = 0; i < 20; i += 1) expect(deal(setup(3, 1, 'talk'), words, new Set(), random).word.group).toBe('talk');
    expect(deal(setup(3, 1, 'talk'), words, new Set(['Hat trick']), random).word.word).toBe('Slam dunk');
    expect(['Hat trick', 'Slam dunk']).toContain(deal(setup(3, 1, 'talk'), words, new Set(['Hat trick', 'Slam dunk']), random).word.word);
    expect(() => deal(setup(3, 1, 'nba'), words, new Set(), random)).toThrow(/no words/);
  });

  it('tidies names so two cards can never be confused', () => {
    expect(cleanNames(['  Sam ', '', 'sam', 'A very long name indeed', 'Sam'])).toEqual(['Sam', 'Player 2', 'sam 2', 'A very long', 'Sam 3']);
  });

  it('decides the vote: the group wins only by naming every imposter and nobody else', () => {
    const dealt = { word: words[0]!, imposter: [false, true, false, true, false], starter: 0 };
    expect(groupWins(dealt, [1, 3])).toBe(true);
    expect(groupWins(dealt, [3, 1])).toBe(true);
    expect(groupWins(dealt, [1])).toBe(false);
    expect(groupWins(dealt, [1, 2])).toBe(false);
    expect(groupWins(dealt, [])).toBe(false);
  });
});

describe('result titles', () => {
  it('climb with the score', () => {
    expect([0, 1, 2, 3, 5, 6, 9, 10, 14, 15, 40].map(streakTier)).toEqual(['Benched', 'Rookie', 'Rookie', 'Starter', 'Starter', 'All-Star', 'All-Star', 'MVP', 'MVP', 'Hall of Famer', 'Hall of Famer']);
    expect(blitzTier(10, 60)).toBe('All-Star');
    expect(blitzTier(5, 30)).toBe('All-Star'); // the same pace over a shorter clock earns the same title
    expect(blitzTier(15, 90)).toBe('All-Star');
    expect(blitzTier(0, 60)).toBe('Benched');
    expect(blitzTier(20, 60)).toBe('Hall of Famer');
    expect([0, 5, 20, 45, 60, 85, 100].map(mysteryTier)).toEqual(['Benched', 'Rookie', 'Starter', 'All-Star', 'MVP', 'Hall of Famer', 'Hall of Famer']);
    // a round of five: every score has its own title
    expect([0, 1, 2, 3, 4, 5].map((score) => roundTier(score, 5))).toEqual(['Benched', 'Rookie', 'Starter', 'All-Star', 'MVP', 'Hall of Famer']);
    expect(roundTier(3, 3)).toBe('Hall of Famer'); // a perfect round is the top title whatever its length
    expect(roundTier(0, 0)).toBe('Benched');
  });
});
