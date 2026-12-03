import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHORTEST_LIST, buildDaily, dailyFile, gridFile, mysteryOn, readDailyIndex, serializeDaily } from '../../scripts/lib/daily';
import { loadFacts } from '../../scripts/lib/facts';
import { squadProblems, squadWorld } from '../../scripts/lib/games';
import { contentPaths } from '../../scripts/lib/paths';
import { keptFloor, loadPeople } from '../../scripts/lib/people';
import { loadConfig } from '../../scripts/lib/publish';
import { STATS } from '../../src/shared/catalog';
import { addDays } from '../../src/shared/dates';
import { BUST_CARDS, GAME_CYCLE, RANK_CARDS, SQUAD_GROUPS, bestBust, onBoard, type BustSet, type CutsSet, type NameplateSet, type RankSet, type SquadSet } from '../../src/shared/games';
import { GRID_CATEGORIES, dealBoard, rowLevels, type GridBank } from '../../src/shared/grid';
import type { Person } from '../../src/shared/people';
import { RARE_PROMPTS, type RareSet } from '../../src/shared/rare';
import { STATLINE_GUESSES, statClues, type StatLineSet } from '../../src/shared/statline';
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
    for (const order of slots) for (const at of new Set(order)) expect(onBoard(cuts.boards[at]!).length).toBeGreaterThanOrEqual(10);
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
  const build = buildDaily(facts, version.id, loadConfig(paths).seed, mysteryOn(paths, version.from), picks, loadPeople(paths, facts));

  it('produces the published files byte for byte', () => {
    const files = serializeDaily(paths, build);
    // five games built from the fact pool, Stat Line and Rare Finds from the people files, and the Big Board bank
    expect(files.size).toBe(picks.length * 7 + 1);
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

// ---------------------------------------------------------- Stat Line, Rare Finds, Big Board

const facts = loadFacts(paths);
const people = loadPeople(paths, facts);
const floor = keptFloor(facts);
const LINE_KEY: Record<string, string> = { goals: 'goals', assists: 'assists', points: 'points', threes: 'threes', passing_yards: 'passYds', rushing_yards: 'rushYds', receiving_tds: 'recTd' };

describe('the people files', () => {
  it('agree with every fact record: same player, same season, same number', () => {
    let checked = 0;
    for (const record of facts.records) {
      const person = people.byRef.get(`${record.league}:${record.playerId}`);
      expect(person, `${record.league}:${record.playerId}`).toBeDefined();
      const season = person!.seasons.find((one) => one.season === record.season);
      // An NFL player whose line is for another position (a quarterback's rushing yards) is not in that position's line.
      const key = LINE_KEY[record.stat]!;
      if (!season || season.line[key] === undefined) continue;
      expect(season.line[key], `${record.player} ${record.seasonLabel} ${record.stat}`).toBe(record.value);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(facts.records.length * 0.95);
  });

  it('know where most players went to school or were born', () => {
    const share = (league: 'nhl' | 'nba' | 'nfl', test: (person: Person) => boolean): number => people.files[league].people.filter(test).length / people.files[league].people.length;
    expect(share('nhl', (person) => Boolean(person.born))).toBeGreaterThan(0.95);
    expect(share('nba', (person) => Boolean(person.college))).toBeGreaterThan(0.95);
    expect(share('nfl', (person) => Boolean(person.college))).toBeGreaterThan(0.95);
    expect(share('nfl', (person) => Boolean(person.draft))).toBeGreaterThan(0.8);
  });
});

describe.each(ALL_PICKS.map((pick) => [pickKey(pick), pick] as const))('Stat Line and Rare Finds, pick %s', (_key, pick) => {
  const statline = JSON.parse(readFileSync(dailyFile(paths, version.id, 'statline', pick), 'utf8')) as StatLineSet;
  const rare = JSON.parse(readFileSync(dailyFile(paths, version.id, 'rare', pick), 'utf8')) as RareSet;

  it('Stat Line: a different player every day of the list, from the pick, with his real numbers and five clues', () => {
    expect(statline.puzzles.length).toBeGreaterThanOrEqual(SHORTEST_LIST);
    const seen = new Set<string>();
    for (const puzzle of statline.puzzles) {
      expect(pickLeagues(pick)).toContain(puzzle.league);
      const name = statline.names[puzzle.league]![puzzle.answer]!;
      const matches = people.files[puzzle.league].people.filter((person) => person.name === name);
      expect(matches, name).toHaveLength(1);
      expect(seen.has(`${puzzle.league}:${name}`), name).toBe(false);
      seen.add(`${puzzle.league}:${name}`);
      for (const season of puzzle.seasons) {
        expect(inSpan(pick, puzzle.league, season.season), `${name} ${season.seasonLabel}`).toBe(true);
        expect(season).toEqual(matches[0]!.seasons.find((one) => one.season === season.season));
      }
      const clues = statClues(puzzle, name);
      expect(clues).toHaveLength(STATLINE_GUESSES - 1);
      expect(clues.at(-1)!.kind).toBe('initials');
    }
  });

  it('Rare Finds: seven prompts a day, no prompt twice, and every right answer really is one', () => {
    expect(rare.days.length).toBeGreaterThanOrEqual(1);
    const ids = rare.days.flat().map((prompt) => prompt.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const day of rare.days) expect(day).toHaveLength(RARE_PROMPTS);
    for (const prompt of rare.days.flat()) {
      expect(pickLeagues(pick)).toContain(prompt.league);
      const [, stat, value, kind, which] = prompt.id.split(':') as [string, string, string, string | undefined, string | undefined];
      const threshold = Number(value);
      const names = rare.names[prompt.league]!;
      const given = new Set(prompt.answers.map(([index]) => names[index]));
      // Who reaches the threshold in the seasons the prompt covers, straight from the fact records.
      const records = facts.records.filter(
        (record) => record.league === prompt.league && record.stat === stat && record.value >= threshold && inSpan(pick, record.league, record.season) && (kind !== 'season' || record.season === Number(which)),
      );
      // Certain: the threshold is above the lowest total kept in every season it covers.
      for (const season of new Set(records.map((record) => record.season))) expect(threshold, prompt.text).toBeGreaterThan(floor.get(`${prompt.league}|${stat}|${season}`)!);
      const reaching = new Set(records.map((record) => people.byRef.get(`${record.league}:${record.playerId}`)!.name));
      if (kind === undefined || kind === 'season') expect(given, prompt.text).toEqual(reaching);
      else for (const name of given) expect(reaching.has(name!), `${prompt.text}: ${name}`).toBe(true);
      expect(prompt.answers.length).toBeGreaterThanOrEqual(6);
      // Rarity never goes down the list: the best-known names are the common ones.
      const tiers = prompt.answers.map(([, rarity]) => rarity);
      expect([...tiers].sort((x, y) => x - y)).toEqual(tiers);
    }
  });
});

describe('Big Board', () => {
  const bank = JSON.parse(readFileSync(gridFile(paths, version.id), 'utf8')) as GridBank;

  it('has every category at every level, and no question twice', () => {
    expect(bank.categories.length).toBeGreaterThanOrEqual(GRID_CATEGORIES);
    for (const category of bank.categories) for (const level of [1, 2, 3, 4, 5]) expect(bank.questions.filter((question) => question.category === category.id && question.level === level).length, `${category.id} ${level}`).toBeGreaterThanOrEqual(10);
    expect(new Set(bank.questions.map((question) => question.id)).size).toBe(bank.questions.length);
    for (const question of bank.questions) expect(question.answer.length).toBeGreaterThan(0);
  });

  it('gets the league leaders and the head-to-heads right', () => {
    for (const question of bank.questions.filter((one) => one.category === 'leaders' || one.category === 'versus')) {
      const [, league, stat, season] = question.id.split(':');
      const records = facts.records.filter((record) => record.league === league && record.stat === stat && record.season === Number(season)).sort((x, y) => y.value - x.value);
      expect(records[0]!.player, question.ask).toBe(question.answer);
      expect(records[0]!.value).toBeGreaterThan(records[1]!.value);
    }
  });

  it('deals a full board of either size, a different one for a different seed', () => {
    for (const rows of [3, 5] as const) {
      const board = dealBoard(bank, rows, 'one');
      expect(board.categories).toHaveLength(GRID_CATEGORIES);
      expect(board.cells).toHaveLength(rows);
      const ids = board.cells.flat();
      expect(new Set(ids).size).toBe(ids.length);
      board.cells.forEach((row, r) => row.forEach((id, c) => {
        const question = bank.questions.find((one) => one.id === id)!;
        expect(question.category).toBe(board.categories[c]!.id);
        expect(question.level).toBe(rowLevels(rows)[r]);
      }));
    }
    expect(dealBoard(bank, 3, 'one')).not.toEqual(dealBoard(bank, 3, 'two'));
  });
});
