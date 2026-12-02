import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadFacts, type FactStore } from '../../scripts/lib/facts';
import { ShortageError, generate } from '../../scripts/lib/generate';
import { History, allQuestions, emptyLedger, loadLedger } from '../../scripts/lib/ledger';
import { contentPaths, dayFile, sha256, type ContentPaths } from '../../scripts/lib/paths';
import { ContentError, appendDays } from '../../scripts/lib/publish';
import { readIndex, readPublished, validateContent } from '../../scripts/lib/validate';
import { QUESTIONS_PER_DAY } from '../../src/shared/catalog';
import { addDays, dayRange } from '../../src/shared/dates';
import { keyOf, matchupOf, subjectsOf } from '../../src/shared/keys';
import { record, store, syntheticStore } from '../helpers/facts';

/**
 * The generator and the publish step, run for real in throwaway folders.
 * Real facts are used where the amount of content matters; small synthetic
 * stores are used to force the rare situations.
 */

const realFacts = loadFacts(contentPaths());
const roots: string[] = [];

function freshRoot(config: { seed?: string; launchDay?: string; batchDays?: number } = {}): ContentPaths {
  const root = mkdtempSync(join(tmpdir(), 'dsp-'));
  roots.push(root);
  mkdirSync(join(root, 'content'), { recursive: true });
  writeFileSync(
    join(root, 'content', 'config.json'),
    JSON.stringify({ seed: config.seed ?? 'test-seed', launchDay: config.launchDay ?? '2026-12-01', batchDays: config.batchDays ?? 14 }),
  );
  return contentPaths(root);
}

function snapshot(paths: ContentPaths): Map<string, string> {
  const files = new Map<string, string>();
  if (!existsSync(paths.daysDir)) return files;
  for (const name of readdirSync(paths.daysDir).sort()) files.set(name, sha256(readFileSync(join(paths.daysDir, name))));
  return files;
}

function listAll(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(`${full.slice(root.length)}:${sha256(readFileSync(full))}`);
    }
  };
  walk(root);
  return out.sort();
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('appending a batch', () => {
  it('publishes 14 valid days and a preview shows exactly what gets published', () => {
    const paths = freshRoot();
    const preview = appendDays({ paths, facts: realFacts, dryRun: true });
    expect(preview.written).toEqual([]);
    expect(existsSync(paths.daysDir)).toBe(false); // a preview writes nothing

    const result = appendDays({ paths, facts: realFacts });
    expect(result.dates).toEqual(dayRange('2026-12-01', 14));
    expect(result.coverageEnd).toBe('2026-12-14');
    expect(result.manifests).toEqual(preview.manifests);
    expect(result.report).toBe(preview.report);
    expect(result.report).toContain('## Distribution');
    expect(result.report).toContain('## Preview');
    expect(result.report).toContain('Where the correct answer sits');

    const published = readPublished(paths);
    expect(published.map((day) => day.day)).toEqual(result.dates);
    expect(readIndex(paths)).toEqual({ v: 1, days: result.dates });
    const check = validateContent({ days: published, index: readIndex(paths), ledger: loadLedger(paths), facts: realFacts });
    expect(check.issues).toEqual([]);
    expect(check.questions).toBe(14 * QUESTIONS_PER_DAY);
    expect(existsSync(join(paths.batchesDir, '2026-12-01_2026-12-14.md'))).toBe(true);
  });

  it('is reproducible: the same inputs give the same bytes', () => {
    const one = freshRoot();
    const two = freshRoot();
    appendDays({ paths: one, facts: realFacts });
    appendDays({ paths: two, facts: realFacts });
    expect(snapshot(one)).toEqual(snapshot(two));
    const other = freshRoot({ seed: 'another-seed' });
    appendDays({ paths: other, facts: realFacts });
    expect(snapshot(other)).not.toEqual(snapshot(one));
  });

  it('extends the schedule in one step and leaves published files byte-for-byte unchanged', () => {
    const paths = freshRoot();
    appendDays({ paths, facts: realFacts, days: 14 });
    const before = snapshot(paths);
    const ledgerBefore = loadLedger(paths);
    expect(before.size).toBe(14);

    const second = appendDays({ paths, facts: realFacts, days: 7 }); // start is worked out from the last published date
    expect(second.dates).toEqual(dayRange('2026-12-15', 7));

    const after = snapshot(paths);
    expect(after.size).toBe(21);
    for (const [name, hash] of before) expect(after.get(name), name).toBe(hash);
    const ledgerAfter = loadLedger(paths);
    for (const [day, entry] of Object.entries(ledgerBefore.days)) expect(ledgerAfter.days[day]).toEqual(entry);
    expect(readIndex(paths)!.days).toEqual(dayRange('2026-12-01', 21));

    // The whole history still passes every rule: nothing from the first batch is repeated in the second.
    const published = readPublished(paths);
    const check = validateContent({ days: published, index: readIndex(paths), ledger: ledgerAfter, facts: realFacts });
    expect(check.issues).toEqual([]);
    const keys = published.flatMap((day) => allQuestions(day.manifest).map(keyOf));
    expect(new Set(keys).size).toBe(21 * QUESTIONS_PER_DAY);
  });

  it('gives a date the same lineup whether it was generated in one batch or two', () => {
    const split = freshRoot();
    appendDays({ paths: split, facts: realFacts, days: 9 });
    appendDays({ paths: split, facts: realFacts, days: 12 });
    const whole = freshRoot();
    appendDays({ paths: whole, facts: realFacts, days: 21 });
    expect(snapshot(split)).toEqual(snapshot(whole));
  });

  it('refuses to regenerate a published date, to leave a gap, or to overwrite a file', () => {
    const paths = freshRoot();
    appendDays({ paths, facts: realFacts, days: 3 });
    const before = listAll(paths.root);
    expect(() => appendDays({ paths, facts: realFacts, start: '2026-12-02', days: 3 })).toThrow(/already published/);
    expect(() => appendDays({ paths, facts: realFacts, start: '2026-12-01', days: 1 })).toThrow(/already published/);
    expect(() => appendDays({ paths, facts: realFacts, start: '2026-12-10', days: 3 })).toThrow(/gap/);
    expect(() => appendDays({ paths, facts: realFacts, start: 'next week', days: 3 })).toThrow(/--start/);
    expect(() => appendDays({ paths, facts: realFacts, days: 0 })).toThrow(/--days/);
    expect(listAll(paths.root)).toEqual(before);
  });

  it('refuses to build on a published file that was edited', () => {
    const paths = freshRoot();
    appendDays({ paths, facts: realFacts, days: 3 });
    const file = dayFile(paths, '2026-12-02');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"v": 1', '"v": 1 '));
    let caught: unknown;
    try {
      appendDays({ paths, facts: realFacts, days: 3 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ContentError);
    expect((caught as ContentError).issues.map((issue) => issue.rule)).toContain('immutability');
    expect(readPublished(paths)).toHaveLength(3);
  });

  it('honours the blocklist for players, facts and exact questions', () => {
    const open = freshRoot();
    const first = appendDays({ paths: open, facts: realFacts, days: 2, dryRun: true });
    const questions = first.manifests.flatMap(allQuestions);
    const blockedPlayer = `${questions[0]!.league}:${subjectsOf(questions[0]!)[0]!.id}`;
    const single = questions.find((question) => question.mechanic !== 'more' && `${question.league}:${subjectsOf(question)[0]!.id}` !== blockedPlayer)!;
    const pair = questions.find((question) => question.mechanic === 'more' && !subjectsOf(question).some((s) => `${question.league}:${s.id}` === blockedPlayer))!;

    const blocked = freshRoot();
    writeFileSync(blocked.blocklist, JSON.stringify({ players: [blockedPlayer], facts: [keyOf(single)], keys: [keyOf(pair)] }));
    const second = appendDays({ paths: blocked, facts: realFacts, days: 14, dryRun: true });
    const after = second.manifests.flatMap(allQuestions);
    expect(after.flatMap((question) => subjectsOf(question).map((s) => `${question.league}:${s.id}`))).not.toContain(blockedPlayer);
    expect(after.map(keyOf)).not.toContain(keyOf(single));
    expect(after.map(keyOf)).not.toContain(keyOf(pair));
    expect(after).toHaveLength(14 * QUESTIONS_PER_DAY);
  });
});

describe('insufficient data', () => {
  it('fails with an actionable shortage report and writes nothing', () => {
    // Enough for a few days, nowhere near enough for sixty.
    const small = syntheticStore({ seasons: 4, playersPerSeason: 12 });
    const paths = freshRoot();
    const before = listAll(paths.root);
    let caught: unknown;
    try {
      appendDays({ paths, facts: small, days: 60 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ShortageError);
    const message = (caught as ShortageError).message;
    expect(message).toMatch(/^Not enough content to fill \d{4}-\d{2}-\d{2} (nhl|nba|nfl|mixed) question [1-5]: (NHL|NBA|NFL) \w+ \((more|line|closest)\)\./);
    expect(message).toContain('Candidates left after each rule:');
    expect(message).toMatch(/\b0\s+(totals never asked about before|pairs never asked before|totals that allow a fair question|pairs outside the 7-day matchup cooldown|player and fact not already used today)/);
    expect(message).toContain('Nothing was written.');
    expect(message).toContain('npm run content:import');
    expect(message).toContain('POOL_DEPTH');
    expect(message).toContain('--days');
    expect((caught as ShortageError).stages.length).toBeGreaterThan(2);
    expect(listAll(paths.root)).toEqual(before); // all or nothing
  });

  it('publishes a short batch cleanly from a small store', () => {
    const small = syntheticStore({ seasons: 4, playersPerSeason: 12 });
    const paths = freshRoot();
    const result = appendDays({ paths, facts: small, days: 2 });
    expect(result.dates).toHaveLength(2);
    const check = validateContent({ days: readPublished(paths), index: readIndex(paths), ledger: loadLedger(paths), facts: small });
    expect(check.issues).toEqual([]);
  });

  it('never invents a question when a league has no data at all', () => {
    const noFootball = syntheticStore({ leagues: ['nhl', 'nba'] });
    expect(() => generate({ facts: noFootball, ledger: emptyLedger(), seed: 's', days: ['2026-12-01'] })).toThrow(ShortageError);
  });

  it('reports a shortage rather than breaking the matchup cooldown or repeating a pair', () => {
    // One league-stat-season with exactly two comparable players: only one pair exists for it.
    const facts: FactStore = syntheticStore({ seasons: 6, playersPerSeason: 14 });
    const goals = facts.records.filter((entry) => !(entry.league === 'nhl' && entry.stat === 'goals'));
    const onlyPair = [
      record({ league: 'nhl', stat: 'goals', season: 2015, playerId: 'nhl-1', player: 'NHL Player 1', value: 50, rank: 1 }),
      record({ league: 'nhl', stat: 'goals', season: 2015, playerId: 'nhl-2', player: 'NHL Player 2', value: 48, rank: 2 }),
    ];
    const thin = store([...goals, ...onlyPair]);
    let caught: unknown;
    let manifests = 0;
    try {
      // Run long enough that the NHL goals comparison is planned more than once.
      manifests = generate({ facts: thin, ledger: emptyLedger(), seed: 's', days: dayRange('2026-12-01', 40) }).manifests.length;
    } catch (error) {
      caught = error;
    }
    expect(manifests).toBe(0);
    expect(caught).toBeInstanceOf(ShortageError);
    expect((caught as ShortageError).slot.league).toBe('nhl');
    expect((caught as ShortageError).slot.stat).toBe('goals');
  });
});

describe('cooldowns and history', () => {
  it('keeps a matchup resting for seven days in both directions', () => {
    const history = new History();
    const days = dayRange('2026-12-01', 30);
    const { manifests } = generate({ facts: realFacts, ledger: emptyLedger(), seed: 'cooldown', days });
    for (const manifest of manifests) for (const question of allQuestions(manifest)) history.recordQuestion(manifest.date, question);
    const pair = manifests.flatMap(allQuestions).find((question) => question.mechanic === 'more')!;
    if (pair.mechanic !== 'more') throw new Error('unreachable');
    const usedOn = manifests.find((manifest) => allQuestions(manifest).includes(pair))!.date;
    for (let offset = -7; offset <= 7; offset += 1) {
      expect(history.matchupCoolingDown(pair.league, pair.a.id, pair.b.id, addDays(usedOn, offset)), `offset ${offset}`).toBe(true);
    }
    expect(history.matchupCoolingDown(pair.league, pair.b.id, pair.a.id, addDays(usedOn, 8))).toBe(false);
    expect(history.matchupCoolingDown(pair.league, pair.a.id, pair.b.id, addDays(usedOn, -8))).toBe(false);
    expect(history.matchupCoolingDown(pair.league, pair.a.id, 'someone-else', usedOn)).toBe(false);
  });

  it('over 60 days never repeats a meaning, a same-day fact, or a matchup inside the cooldown', () => {
    const days = dayRange('2027-01-01', 60);
    const { manifests, relaxations } = generate({ facts: realFacts, ledger: emptyLedger(), seed: 'long-run', days });
    const keys = new Set<string>();
    const lastMatchup = new Map<string, number>();
    manifests.forEach((manifest, dayIndex) => {
      const dayFacts = new Set<string>();
      for (const question of allQuestions(manifest)) {
        expect(keys.has(question.key), question.id).toBe(false);
        keys.add(question.key);
        for (const subject of subjectsOf(question)) {
          const fact = `${question.league}|${question.stat}|${question.season}|${subject.id}`;
          expect(dayFacts.has(fact), question.id).toBe(false);
          dayFacts.add(fact);
        }
        const matchup = matchupOf(question);
        if (matchup) {
          const before = lastMatchup.get(matchup);
          if (before !== undefined) expect(dayIndex - before, `${matchup}`).toBeGreaterThan(7);
          lastMatchup.set(matchup, dayIndex);
        }
      }
    });
    expect(keys.size).toBe(60 * QUESTIONS_PER_DAY);
    expect(relaxations).toEqual([]); // with the real pool, no preference had to give
  });

  it('only appends after the last published date', () => {
    const { manifests } = generate({ facts: realFacts, ledger: emptyLedger(), seed: 's', days: ['2026-12-01', '2026-12-02'] });
    expect(manifests).toHaveLength(2);
    expect(() => generate({ facts: realFacts, ledger: emptyLedger(), seed: 's', days: ['2026-12-01', '2026-12-03'] })).toThrow(/consecutive/);
    expect(() => generate({ facts: realFacts, ledger: emptyLedger(), seed: 's', days: [] })).toThrow(/No dates/);
  });
});
