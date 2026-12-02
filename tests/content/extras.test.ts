import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ARCADE_PLAYER_CAP, ARCADE_QUOTA, MYSTERY_PLAYERS, PARTY_PLAYERS, buildExtras, checkExtras, mainRole, serializeExtras, type ExtrasBundle } from '../../scripts/lib/extras';
import { loadFacts } from '../../scripts/lib/facts';
import { allQuestions, arcadeKeys, dailyKeys, latestExtras, loadLedger } from '../../scripts/lib/ledger';
import { contentPaths, extrasFile, sha256, type ContentPaths } from '../../scripts/lib/paths';
import { ContentError, appendDays, publishExtras } from '../../scripts/lib/publish';
import { readIndex, readPublished, readPublishedExtras, validateContent } from '../../scripts/lib/validate';
import { LEAGUES, MECHANICS, STATS } from '../../src/shared/catalog';
import { correctChoice, problemsWith } from '../../src/shared/evaluate';
import { EXTRAS_FILES, extrasFor, initialsOf, type ArcadePool, type MysterySet, type PartySet } from '../../src/shared/extras';
import type { BustSet, CutsSet, NameplateSet, RankSet, SquadSet } from '../../src/shared/games';
import { factKeysOf, keyOf, subjectsOf } from '../../src/shared/keys';
import { record } from '../helpers/facts';

/**
 * The arcade data that is actually published in this repository, and the
 * rules for publishing the next version.
 */

const paths = contentPaths();
const facts = loadFacts(paths);
const ledger = loadLedger(paths);
const latest = latestExtras(ledger)!;
const read = <T>(name: string): T => JSON.parse(readFileSync(extrasFile(paths, latest.id, name), 'utf8')) as T;
const arcade = read<ArcadePool>('arcade');
const mystery = read<MysterySet>('mystery');
const party = read<PartySet>('party');
const games = {
  cuts: read<CutsSet>('cuts'),
  squads: read<SquadSet>('squads'),
  rank: read<RankSet>('rank'),
  bust: read<BustSet>('bust'),
  nameplate: read<NameplateSet>('nameplate'),
};

const roots: string[] = [];
function freshRoot(): ContentPaths {
  const root = mkdtempSync(join(tmpdir(), 'dsp-extras-'));
  roots.push(root);
  mkdirSync(join(root, 'content'), { recursive: true });
  writeFileSync(join(root, 'content', 'config.json'), JSON.stringify({ seed: 'test-seed', launchDay: '2026-12-01', batchDays: 14 }));
  return contentPaths(root);
}
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('published arcade data', () => {
  it('passes every content rule together with the daily lineups', () => {
    const result = validateContent({ days: readPublished(paths), index: readIndex(paths), ledger, facts, extras: readPublishedExtras(paths) });
    expect(result.issues).toEqual([]);
  });

  it('matches the hashes recorded when it was published, and the index points at it', () => {
    for (const name of EXTRAS_FILES) {
      const bytes = readFileSync(extrasFile(paths, latest.id, name));
      expect(sha256(bytes), name).toBe(latest.entry.files[name]);
      expect(bytes.includes(0x0d)).toBe(false);
    }
    expect(readIndex(paths)!.extras).toEqual(Object.entries(ledger.extras!).map(([id, entry]) => ({ id, from: entry.from })));
  });
});

describe('Sudden Death and Blitz questions', () => {
  it('has the planned number of questions per league and mechanic', () => {
    for (const league of LEAGUES) {
      for (const mechanic of MECHANICS) {
        const own = arcade.questions.filter((question) => question.league === league && question.mechanic === mechanic);
        expect(own, `${league} ${mechanic}`).toHaveLength(ARCADE_QUOTA[mechanic]);
        expect(new Set(own.map((question) => question.stat))).toEqual(new Set(STATS[league].map((stat) => stat.key)));
      }
    }
    expect(new Set(arcade.questions.map((question) => question.id)).size).toBe(arcade.questions.length);
  });

  it('gives every question exactly one correct answer, shown values straight from the fact records', () => {
    for (const question of arcade.questions) {
      expect(problemsWith(question), question.id).toEqual([]);
      const keys = factKeysOf(question);
      subjectsOf(question).forEach((subject, i) => {
        const fact = facts.byKey.get(keys[i]!);
        expect(fact, `${question.id} ${subject.name}`).toBeDefined();
        expect(fact!.value).toBe(subject.value);
        expect(fact!.player).toBe(subject.name);
        expect(fact!.sourceUrl).toMatch(/^https:\/\/github\.com\//);
      });
      expect(arcade.sources[question.source]!.url).toMatch(/^https:\/\/github\.com\//);
    }
  });

  it('never repeats a meaning, never repeats a total, and never matches a daily question', () => {
    const keys = arcade.questions.map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
    const used = arcade.questions.flatMap(factKeysOf);
    expect(new Set(used).size).toBe(used.length);
    const daily = dailyKeys(ledger);
    expect(keys.filter((key) => daily.has(key))).toEqual([]);
    expect(arcadeKeys(ledger)).toEqual(new Set(keys));
  });

  it('spreads players and balances where the correct answer sits', () => {
    const appearances = new Map<string, number>();
    for (const question of arcade.questions) {
      for (const subject of subjectsOf(question)) {
        const ref = `${question.league}:${subject.id}`;
        appearances.set(ref, (appearances.get(ref) ?? 0) + 1);
      }
    }
    expect(Math.max(...appearances.values())).toBeLessThanOrEqual(ARCADE_PLAYER_CAP);
    expect(appearances.size).toBeGreaterThan(200);
    for (const league of LEAGUES) {
      for (const mechanic of MECHANICS) {
        const own = arcade.questions.filter((question) => question.league === league && question.mechanic === mechanic);
        const choices = mechanic === 'closest' ? 3 : 2;
        const counts = Array.from({ length: choices }, (_, choice) => own.filter((question) => correctChoice(question) === choice).length);
        expect(Math.max(...counts) - Math.min(...counts), `${league} ${mechanic}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('keeps future daily lineups from repeating an arcade question', () => {
    const { manifests } = { manifests: appendDays({ paths: freshRootWithLedger(), facts, days: 21 }).manifests };
    const arcadeMeanings = arcadeKeys(ledger);
    const clash = manifests.flatMap(allQuestions).map(keyOf).filter((key) => arcadeMeanings.has(key));
    expect(manifests).toHaveLength(21);
    expect(clash).toEqual([]);
  });
});

/** A throwaway copy of this repository's published content, to append to. */
function freshRootWithLedger(): ContentPaths {
  const copy = freshRoot();
  const copyFile = (from: string, to: string): void => {
    mkdirSync(join(to, '..'), { recursive: true });
    writeFileSync(to, readFileSync(from));
  };
  copyFile(paths.ledger, copy.ledger);
  copyFile(paths.index, copy.index);
  for (const name of readdirSync(paths.daysDir)) copyFile(join(paths.daysDir, name), join(copy.daysDir, name));
  for (const id of readdirSync(paths.extrasDir)) {
    for (const name of readdirSync(join(paths.extrasDir, id))) copyFile(join(paths.extrasDir, id, name), join(copy.extrasDir, id, name));
  }
  return copy;
}

describe('Mystery Player clues', () => {
  it('lists the planned number of players per league, each guessable by name', () => {
    for (const league of LEAGUES) {
      const data = mystery.leagues[league];
      expect(data.players, league).toHaveLength(MYSTERY_PLAYERS);
      expect(new Set(data.players.map((player) => player.id)).size).toBe(MYSTERY_PLAYERS);
      const names = data.names.map((entry) => entry.name);
      expect(new Set(names).size).toBe(names.length);
      expect([...names].sort((x, y) => x.localeCompare(y))).toEqual(names);
      for (const player of data.players) expect(data.names).toContainEqual({ id: player.id, name: player.name });
    }
  });

  it('states only what the fact records say', () => {
    for (const league of LEAGUES) {
      const own = facts.records.filter((entry) => entry.league === league && entry.season <= latest.entry.through[league]);
      for (const player of mystery.leagues[league].players) {
        const records = own.filter((entry) => entry.playerId === player.id);
        const seasons = [...new Set(records.map((entry) => entry.season))].sort((x, y) => x - y);
        expect(records.length, player.name).toBeGreaterThan(0);
        expect(player.seasons).toBe(seasons.length);
        expect(player.first).toBe(records.find((entry) => entry.season === seasons[0])!.seasonLabel);
        expect(player.last).toBe(records.find((entry) => entry.season === seasons.at(-1))!.seasonLabel);
        expect(player.initials).toBe(initialsOf(player.name));
        // the best-season line: every number is a recorded total for that player and season
        for (const entry of player.best.line) {
          const fact = records.find((candidate) => candidate.seasonLabel === player.best.season && candidate.stat === entry.stat);
          expect(fact?.value, `${player.name} ${player.best.season} ${entry.stat}`).toBe(entry.value);
        }
        expect(player.best.line.length).toBeGreaterThan(0);
        // "led the league": his total equals the highest recorded total that season
        for (const lead of player.leads) {
          const times = records.filter(
            (entry) => entry.stat === lead.stat && entry.value === Math.max(...own.filter((other) => other.stat === lead.stat && other.season === entry.season).map((other) => other.value)),
          ).length;
          expect(times, `${player.name} led ${lead.stat}`).toBe(lead.times);
          expect(times).toBeGreaterThan(0);
        }
        expect(player.teams.length, `${player.name} teams`).toBeGreaterThan(0);
        expect(player.teamsNote).toBe(league === 'nfl' ? 'season-end' : records.some((entry) => entry.combined) && league === 'nba' ? 'some-split' : 'all');
      }
    }
  });

  it('knows a few clues that any fan can confirm', () => {
    const find = (league: 'nhl' | 'nba' | 'nfl', name: string) => mystery.leagues[league].players.find((player) => player.name === name);
    const crosby = find('nhl', 'Sidney Crosby');
    if (crosby) {
      expect(crosby).toMatchObject({ position: 'Forward', teams: ['Pittsburgh Penguins'], initials: 'S. C.' });
      expect(crosby.best).toEqual({ season: '2013–14', line: [{ stat: 'goals', value: 36 }, { stat: 'assists', value: 68 }, { stat: 'points', value: 104 }] });
    }
    const mahomes = find('nfl', 'Patrick Mahomes');
    if (mahomes) expect(mahomes).toMatchObject({ position: 'Quarterback', teams: ['Chiefs'], best: { season: '2022', line: [{ stat: 'passing_yards', value: 5250 }] } });
    const mcdavid = find('nhl', 'Connor McDavid');
    if (mcdavid) expect(mcdavid.best).toEqual({ season: '2022–23', line: [{ stat: 'goals', value: 64 }, { stat: 'assists', value: 89 }, { stat: 'points', value: 153 }] });
    const curry = find('nba', 'Stephen Curry');
    if (curry) expect(curry).toMatchObject({ position: 'Guard', teams: ['Golden State Warriors'] });
    expect([crosby, mahomes, curry].filter(Boolean).length).toBeGreaterThanOrEqual(2);
  });

  it('builds initials from the first name and the start of the surname', () => {
    expect(initialsOf('Sidney Crosby')).toBe('S. C.');
    expect(initialsOf('Jimmy Butler III')).toBe('J. B.');
    expect(initialsOf('Odell Beckham Jr.')).toBe('O. B.');
    expect(initialsOf('Amon-Ra St. Brown')).toBe('A. S.');
    expect(initialsOf('T.J. Watt')).toBe('T. W.');
    expect(initialsOf("Ja'Marr Chase")).toBe('J. C.');
    expect(initialsOf("De'Aaron Fox")).toBe('D. F.');
    expect(initialsOf('Shai Gilgeous-Alexander')).toBe('S. G.');
    expect(initialsOf('James van Riemsdyk')).toBe('J. V.');
    expect(initialsOf('Tim Stützle')).toBe('T. S.');
  });

  it('uses the role a player held most often', () => {
    const season = (year: number, role: string) => record({ league: 'nhl', stat: 'points', season: year, playerId: 'x', value: 50, role });
    expect(mainRole([season(2012, 'F'), season(2013, 'D'), season(2014, 'D')])).toBe('D');
    expect(mainRole([season(2012, 'F'), season(2013, 'D')])).toBe('D'); // a tie goes to the later season
  });
});

describe('Imposter words', () => {
  it('has well-known players, every current team and a list of sports terms, each with a hint that does not give it away', () => {
    for (const league of LEAGUES) expect(party.words.filter((entry) => entry.group === league)).toHaveLength(PARTY_PLAYERS);
    expect(party.words.filter((entry) => entry.group === 'teams')).toHaveLength(32 + 30 + 32);
    expect(party.words.filter((entry) => entry.group === 'talk').length).toBeGreaterThanOrEqual(40);
    const words = party.words.map((entry) => entry.word.toLowerCase());
    expect(new Set(words).size).toBe(words.length);
    for (const entry of party.words) {
      expect(entry.hint.length).toBeGreaterThan(2);
      expect(entry.word.toLowerCase()).not.toContain(entry.hint.toLowerCase());
      expect(entry.hint.toLowerCase()).not.toContain(entry.word.toLowerCase());
    }
    // player words are real players from the fact records, hinted by league and position only
    for (const league of LEAGUES) {
      for (const entry of party.words.filter((word) => word.group === league)) {
        expect(facts.records.some((fact) => fact.league === league && fact.player === entry.word), entry.word).toBe(true);
        expect(entry.hint).toMatch(new RegExp(`^${league.toUpperCase()} [a-z ]+$`));
      }
    }
  });
});

describe('the checker catches what it claims to', () => {
  const rulesFor = (mutate: (bundle: Omit<ExtrasBundle, 'through'>) => void): string[] => {
    const bundle = structuredClone({ arcade, mystery, party, ...games });
    mutate(bundle);
    return [...new Set(checkExtras(bundle, facts, dailyKeys(ledger), latest.entry.through).map((issue) => issue.rule))];
  };

  it('accepts the published data', () => {
    expect(rulesFor(() => undefined)).toEqual([]);
  });

  it('flags a repeated meaning, a repeated total and a clash with a daily question', () => {
    expect(
      rulesFor((bundle) => {
        const pair = bundle.arcade.questions.find((question) => question.mechanic === 'more')!;
        if (pair.mechanic === 'more') bundle.arcade.questions.push({ ...pair, id: 'arcade:v1:999', a: pair.b, b: pair.a });
      }),
    ).toEqual(expect.arrayContaining(['semantic duplicate', 'fact reuse']));
    const dailyQuestion = allQuestions(readPublished(paths)[0]!.manifest)[0]!;
    expect(rulesFor((bundle) => void bundle.arcade.questions.push({ ...dailyQuestion, id: 'arcade:v1:998' }))).toContain('semantic duplicate');
  });

  it('flags a changed number, a tie and a clue that is not in the records', () => {
    expect(
      rulesFor((bundle) => {
        const question = bundle.arcade.questions.find((entry) => entry.mechanic === 'line')!;
        if (question.mechanic === 'line') question.subject.value += 1;
      }),
    ).toContain('value');
    expect(
      rulesFor((bundle) => {
        const question = bundle.arcade.questions.find((entry) => entry.mechanic === 'closest')!;
        if (question.mechanic === 'closest') question.options = [question.subject.value - 4, question.subject.value + 4, question.subject.value + 12];
      }),
    ).toContain('unique correct answer');
    expect(rulesFor((bundle) => void (bundle.mystery.leagues.nhl.players[0]!.teams = ['Hartford Whalers']))).toContain('clues');
    expect(rulesFor((bundle) => void (bundle.mystery.leagues.nba.players[0]!.best.line[0]!.value += 1))).toContain('clues');
    expect(rulesFor((bundle) => void bundle.party.words.push({ word: 'Hockey stick', hint: 'Hockey', group: 'talk' }))).toContain('party');
  });

  it('is caught by validation if a published file changes', () => {
    const extras = readPublishedExtras(paths).map((version) => ({ ...version, files: { ...version.files, party: `${version.files.party} ` } }));
    const result = validateContent({ days: readPublished(paths), index: readIndex(paths), ledger, facts, extras });
    expect(result.issues.map((issue) => issue.rule)).toContain('immutability');
  });
});

describe('publishing a version', () => {
  it('is reproducible and equal to what is published here', () => {
    const rebuilt = serializeExtras(buildExtras({ facts, usedKeys: new Set(), id: latest.id, seed: 'daily-sports-picks-2026', through: latest.entry.through }));
    // The published pool was built before any daily lineup existed (the rounds are generated around it); with the same inputs it comes out the same.
    for (const name of EXTRAS_FILES) expect(sha256(rebuilt[name]), name).toBe(latest.entry.files[name]);
  });

  it('writes the first version from launch day, then later versions without touching earlier ones', () => {
    const root = freshRoot();
    appendDays({ paths: root, facts, days: 3 });
    const preview = publishExtras({ paths: root, facts, dryRun: true });
    expect(preview.written).toEqual([]);
    expect(existsSync(root.extrasDir)).toBe(false);

    const first = publishExtras({ paths: root, facts });
    expect(first).toMatchObject({ id: 'v1', from: '2026-12-01' });
    expect(readIndex(root)!.extras).toEqual([{ id: 'v1', from: '2026-12-01' }]);
    const before = Object.fromEntries(EXTRAS_FILES.map((name) => [name, sha256(readFileSync(extrasFile(root, 'v1', name)))]));

    // appending daily lineups keeps the arcade listing in the index
    appendDays({ paths: root, facts, days: 2 });
    expect(readIndex(root)!.extras).toEqual([{ id: 'v1', from: '2026-12-01' }]);
    expect(readIndex(root)!.days).toHaveLength(5);

    expect(() => publishExtras({ paths: root, facts })).toThrow(ContentError); // a later version needs a start day
    expect(() => publishExtras({ paths: root, facts, from: '2026-12-01' })).toThrow(/not after/);
    expect(() => publishExtras({ paths: root, facts, from: 'soon' })).toThrow(/--from/);

    const second = publishExtras({ paths: root, facts, from: '2027-01-10' });
    expect(second.id).toBe('v2');
    expect(readIndex(root)!.extras).toEqual([
      { id: 'v1', from: '2026-12-01' },
      { id: 'v2', from: '2027-01-10' },
    ]);
    for (const name of EXTRAS_FILES) expect(sha256(readFileSync(extrasFile(root, 'v1', name))), name).toBe(before[name]);
    // the new pool avoids the daily questions published since
    const daily = dailyKeys(loadLedger(root));
    expect(second.bundle.arcade.questions.map(keyOf).filter((key) => daily.has(key))).toEqual([]);
    const check = validateContent({ days: readPublished(root), index: readIndex(root), ledger: loadLedger(root), facts, extras: readPublishedExtras(root) });
    expect(check.issues).toEqual([]);
  });

  it('serves each date the version that was current on that date', () => {
    const refs = [
      { id: 'v1', from: '2026-12-01' },
      { id: 'v2', from: '2027-01-10' },
    ];
    expect(extrasFor(refs, '2026-11-30')).toBeNull();
    expect(extrasFor(refs, '2026-12-01')?.id).toBe('v1');
    expect(extrasFor(refs, '2027-01-09')?.id).toBe('v1');
    expect(extrasFor(refs, '2027-01-10')?.id).toBe('v2');
    expect(extrasFor(refs, '2030-01-01')?.id).toBe('v2');
    expect(extrasFor(undefined, '2026-12-01')).toBeNull();
    expect(extrasFor([], '2026-12-01')).toBeNull();
  });
});
