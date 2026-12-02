import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadFacts, recordKey } from '../../scripts/lib/facts';
import { allQuestions, loadLedger } from '../../scripts/lib/ledger';
import { contentPaths, dayFile, sha256 } from '../../scripts/lib/paths';
import { loadConfig } from '../../scripts/lib/publish';
import { summarize } from '../../scripts/lib/report';
import { TUNING } from '../../scripts/lib/tuning';
import { readIndex, readPublished, readPublishedExtras, validateContent } from '../../scripts/lib/validate';
import { LEAGUES, MECHANICS, QUESTIONS_PER_DAY, QUESTIONS_PER_ROUND, ROUNDS, STATS, statInfo } from '../../src/shared/catalog';
import { addDays, daysBetween } from '../../src/shared/dates';
import { correctChoice, distances, problemsWith } from '../../src/shared/evaluate';
import { factKeysOf, keyOf, matchupOf, subjectsOf } from '../../src/shared/keys';
import type { Question } from '../../src/shared/types';

/**
 * Automated checks on what is actually published in this repository.
 * Every launch question goes through every rule.
 */

const paths = contentPaths();
const facts = loadFacts(paths);
const ledger = loadLedger(paths);
const published = readPublished(paths);
const index = readIndex(paths);
const extras = readPublishedExtras(paths);
const config = loadConfig(paths);
const launch = published.filter((day) => day.day >= config.launchDay && day.day < addDays(config.launchDay, 14));
const launchQuestions: Array<{ day: string; question: Question }> = launch.flatMap((day) =>
  allQuestions(day.manifest).map((question) => ({ day: day.day, question })),
);

describe('launch coverage', () => {
  it('has at least 14 consecutive UTC dates starting on launch day', () => {
    expect(published.length).toBeGreaterThanOrEqual(14);
    expect(published[0]!.day).toBe(config.launchDay);
    published.forEach((day, i) => expect(day.day).toBe(addDays(config.launchDay, i)));
    expect(index!.days).toEqual(published.map((day) => day.day));
  });

  it('has 20 distinct questions per day, 280 for the launch fortnight', () => {
    expect(QUESTIONS_PER_DAY).toBe(20);
    expect(launch).toHaveLength(14);
    for (const day of launch) {
      const questions = allQuestions(day.manifest);
      expect(questions, day.day).toHaveLength(QUESTIONS_PER_DAY);
      expect(new Set(questions.map(keyOf)).size).toBe(QUESTIONS_PER_DAY);
      expect(new Set(questions.map((question) => question.id)).size).toBe(QUESTIONS_PER_DAY);
    }
    expect(launchQuestions).toHaveLength(280);
  });
});

describe('every published question', () => {
  it('passes every content rule', () => {
    const result = validateContent({ days: published, index, ledger, facts, extras });
    expect(result.issues).toEqual([]);
    expect(result.questions).toBe(published.length * QUESTIONS_PER_DAY);
  });

  it('has exactly one correct answer, computed from the numbers', () => {
    for (const { question } of launchQuestions) {
      expect(problemsWith(question), question.id).toEqual([]);
      const correct = correctChoice(question);
      if (question.mechanic === 'more') {
        expect(question.a.value).not.toBe(question.b.value);
        expect(correct === 0 ? question.a.value > question.b.value : question.b.value > question.a.value).toBe(true);
      } else if (question.mechanic === 'line') {
        expect(question.benchmark).not.toBe(question.subject.value);
        expect(correct === 0 ? question.subject.value > question.benchmark : question.subject.value < question.benchmark).toBe(true);
      } else {
        const d = distances(question.subject.value, question.options);
        expect(new Set(question.options).size).toBe(3);
        expect(d.filter((distance) => distance === Math.min(...d))).toHaveLength(1);
        expect(d[correct]).toBe(Math.min(...d));
      }
    }
  });

  it('is backed by complete source records, and shows exactly the recorded value', () => {
    let checked = 0;
    for (const { question } of launchQuestions) {
      const keys = factKeysOf(question);
      subjectsOf(question).forEach((subject, i) => {
        const record = facts.byKey.get(keys[i]!);
        expect(record, `${question.id} ${subject.name}`).toBeDefined();
        expect(record!.value).toBe(subject.value);
        expect(record!.player).toBe(subject.name);
        expect(record!.playerId).toBe(subject.id);
        // source URL, retrieval date, season, scope, stable id, stat key, unit, exact value
        expect(record!.sourceUrl).toMatch(/^https:\/\/github\.com\/(sportsdataverse|nflverse)\//);
        expect(record!.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(record!.season).toBe(question.season);
        expect(record!.scope).toBe('regular');
        expect(record!.stat).toBe(question.stat);
        expect(record!.unit).toBe(question.unit);
        expect(Number.isInteger(record!.value)).toBe(true);
        const source = facts.sources[record!.source]!;
        expect(source.license).toBeTruthy();
        expect(source.page).toMatch(/^https:\/\//);
        checked += 1;
      });
      const shown = launch.find((day) => day.day === question.id.slice(0, 10))!.manifest.sources[question.source]!;
      expect(shown.url).toMatch(/^https:\/\/github\.com\//);
      expect(shown.name).toBeTruthy();
      expect(shown.license).toBeTruthy();
    }
    expect(checked).toBe(374); // 94 pairs + 186 single-player questions
  });

  it('prints its season, stat and unit', () => {
    for (const { question } of launchQuestions) {
      const stat = statInfo(question.league, question.stat);
      expect(question.unit).toBe(stat.unit);
      expect(question.seasonLabel).toMatch(question.league === 'nfl' ? /^\d{4}$/ : /^\d{4}–\d{2}$/);
      expect(question.scope).toBe('regular');
    }
  });

  it('compares only players in the same role, in the same season, with close totals', () => {
    for (const { question } of launchQuestions) {
      if (question.mechanic !== 'more') continue;
      const [x, y] = factKeysOf(question).map((key) => facts.byKey.get(key)!);
      expect(x!.role, question.id).toBe(y!.role);
      expect(x!.role).not.toBe('unknown');
      expect(x!.season).toBe(y!.season);
      const high = Math.max(x!.value, y!.value);
      expect((high - Math.min(x!.value, y!.value)) / high).toBeLessThanOrEqual(TUNING.moreMaxGap);
    }
  });
});

describe('round make-up', () => {
  /** How often each value appears, smallest first: [1, 2, 2] is one thing once and two things twice. */
  const tally = (values: readonly string[]): number[] => {
    const counts = new Map<string, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts.values()].sort((x, y) => x - y);
  };

  it('gives each league round five questions from that league: every mechanic and every stat, none more than twice', () => {
    for (const day of launch) {
      for (const league of LEAGUES) {
        const round = day.manifest.rounds[league];
        expect(round).toHaveLength(QUESTIONS_PER_ROUND);
        expect(round.every((question) => question.league === league), `${day.day} ${league}`).toBe(true);
        expect(new Set(round.map((question) => question.mechanic))).toEqual(new Set(MECHANICS));
        expect(tally(round.map((question) => question.mechanic)), `${day.day} ${league}`).toEqual([1, 2, 2]);
        expect(tally(round.map((question) => question.stat)), `${day.day} ${league}`).toEqual([1, 2, 2]);
        // never the same kind of question about the same stat twice in a round
        expect(new Set(round.map((question) => `${question.mechanic}|${question.stat}`)).size).toBe(QUESTIONS_PER_ROUND);
      }
    }
  });

  it('gives the mixed round every league and every mechanic, none more than twice', () => {
    for (const day of launch) {
      const mixed = day.manifest.rounds.mixed;
      expect(mixed).toHaveLength(QUESTIONS_PER_ROUND);
      expect(new Set(mixed.map((question) => question.league)), day.day).toEqual(new Set(LEAGUES));
      expect(tally(mixed.map((question) => question.league)), day.day).toEqual([1, 2, 2]);
      expect(tally(mixed.map((question) => question.mechanic)), day.day).toEqual([1, 2, 2]);
      // a league that appears twice gets two different kinds of question about two different stats
      for (const league of LEAGUES) {
        const own = mixed.filter((question) => question.league === league);
        expect(new Set(own.map((question) => question.mechanic)).size).toBe(own.length);
        expect(new Set(own.map((question) => question.stat)).size).toBe(own.length);
      }
    }
    expect(Object.keys(launch[0]!.manifest.rounds).sort()).toEqual([...ROUNDS].sort());
  });

  it('never asks the same kind of question twice in a row', () => {
    for (const day of launch) {
      for (const round of ROUNDS) {
        const questions = day.manifest.rounds[round];
        for (let i = 1; i < questions.length; i += 1) {
          expect(questions[i]!.mechanic, `${day.day} ${round} ${i + 1}`).not.toBe(questions[i - 1]!.mechanic);
        }
      }
    }
  });

  it('rotates mechanic order and league assignments across days', () => {
    for (const round of ROUNDS) {
      const orders = launch.map((day) => day.manifest.rounds[round].map((question) => `${question.league}:${question.mechanic}`).join(','));
      expect(new Set(orders).size, round).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < orders.length; i += 1) expect(orders[i]).not.toBe(orders[i - 1]);
    }
  });
});

describe('freshness', () => {
  it('never repeats a meaning across any round or date', () => {
    const seen = new Map<string, string>();
    for (const { question } of launchQuestions) {
      const key = keyOf(question);
      expect(question.key).toBe(key);
      expect(seen.get(key), `${question.id} repeats ${seen.get(key)}`).toBeUndefined();
      seen.set(key, question.id);
    }
    expect(seen.size).toBe(280);
  });

  it('never reuses a player-season-stat fact, or a player, within a day', () => {
    for (const day of launch) {
      const questions = allQuestions(day.manifest);
      const factKeys = questions.flatMap(factKeysOf);
      expect(new Set(factKeys).size, day.day).toBe(factKeys.length);
      const players = questions.flatMap((question) => subjectsOf(question).map((subject) => `${question.league}:${subject.id}`));
      expect(new Set(players).size, day.day).toBe(players.length);
    }
  });

  it('keeps every matchup apart by more than seven days, even across stats', () => {
    const last = new Map<string, string>();
    for (const { day, question } of launchQuestions) {
      const matchup = matchupOf(question);
      if (!matchup) continue;
      const before = last.get(matchup);
      if (before) expect(daysBetween(before, day), `${matchup} on ${before} and ${day}`).toBeGreaterThan(TUNING.matchupCooldownDays);
      last.set(matchup, day);
    }
    expect(last.size).toBeGreaterThan(0);
  });

  it('rotates eras, players and stat categories', () => {
    const summary = summarize(launch.map((day) => day.manifest), facts);
    // The rounds also keep clear of whatever that day's other games show, which narrows the choice a little.
    expect(summary.maxPlayerUses).toBeLessThanOrEqual(4);
    expect(summary.distinctPlayers).toBeGreaterThanOrEqual(250);
    for (const league of LEAGUES) {
      const own = launchQuestions.filter(({ question }) => question.league === league).map(({ question }) => question);
      // 70 in the league's own rounds, plus one or two a day in the mixed round
      expect([93, 94]).toContain(own.length);
      for (const stat of STATS[league]) {
        const count = own.filter((question) => question.stat === stat.key).length;
        expect(count, `${league} ${stat.key}`).toBeGreaterThanOrEqual(27);
        expect(count).toBeLessThanOrEqual(35);
      }
      expect(new Set(own.map((question) => question.season)).size, league).toBeGreaterThanOrEqual(12);
    }
    for (const day of launch) {
      for (const league of LEAGUES) {
        const seasons = allQuestions(day.manifest).filter((question) => question.league === league).map((question) => question.season);
        expect(seasons.length).toBeGreaterThanOrEqual(6);
        expect(new Set(seasons).size, `${day.day} ${league}`).toBe(seasons.length); // six or seven questions, each from a different season
      }
    }
  });

  it('balances where the correct answer sits over the batch', () => {
    const { positions } = summarize(launch.map((day) => day.manifest), facts);
    // 280 questions, a third of them of each kind, give or take the mixed round's odd one out
    const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);
    expect(total(positions.more) + total(positions.line) + total(positions.closest)).toBe(280);
    for (const mechanic of MECHANICS) expect(Math.abs(total(positions[mechanic]) - 280 / 3)).toBeLessThan(3);
    expect(Math.abs(positions.more[0]! - positions.more[1]!)).toBeLessThanOrEqual(4);
    expect(Math.abs(positions.line[0]! - positions.line[1]!)).toBeLessThanOrEqual(4);
    expect(Math.max(...positions.closest) - Math.min(...positions.closest)).toBeLessThanOrEqual(2);
  });
});

describe('immutability', () => {
  it('matches the hash recorded for every published file', () => {
    for (const day of published) {
      const bytes = readFileSync(dayFile(paths, day.day));
      expect(sha256(bytes), day.day).toBe(ledger.days[day.day]!.sha256);
      expect(bytes.includes(0x0d)).toBe(false); // LF only
    }
    expect(Object.keys(ledger.days).sort()).toEqual(published.map((day) => day.day));
  });

  it('is caught if a published file changes by even one number', () => {
    const tampered = published.map((day, i) => (i === 0 ? { ...day, text: day.text.replace(/"value": (\d+)/, (_, n: string) => `"value": ${Number(n) + 1}`) } : day));
    expect(tampered[0]!.text).not.toBe(published[0]!.text);
    const result = validateContent({ days: tampered, index, ledger, facts, extras });
    expect(result.issues.map((issue) => issue.rule)).toContain('immutability');
  });
});

describe('the validator catches what it claims to', () => {
  const rulesFor = (mutate: (days: typeof published) => typeof published): string[] => {
    const copy = structuredClone(published);
    return [...new Set(validateContent({ days: mutate(copy), index, ledger, facts, extras }).issues.map((issue) => issue.rule))];
  };
  const firstOf = (days: typeof published, mechanic: Question['mechanic'], dayIndex = 0): Question =>
    allQuestions(days[dayIndex]!.manifest).find((question) => question.mechanic === mechanic)!;

  it('a reversed pair on another day is a semantic duplicate', () => {
    const rules = rulesFor((days) => {
      const original = firstOf(days, 'more', 0);
      if (original.mechanic !== 'more') throw new Error('unreachable');
      const target = days[10]!.manifest.rounds[original.league];
      const slot = target.findIndex((question) => question.mechanic === 'more');
      target[slot] = { ...original, id: target[slot]!.id, a: original.b, b: original.a };
      return days;
    });
    expect(rules).toContain('semantic duplicate');
  });

  it('a new threshold or reshuffled choices for the same total is a semantic duplicate', () => {
    const rules = rulesFor((days) => {
      const original = firstOf(days, 'line', 0);
      if (original.mechanic !== 'line') throw new Error('unreachable');
      const target = days[9]!.manifest.rounds[original.league];
      const slot = target.findIndex((question) => question.mechanic === 'line');
      target[slot] = { ...original, id: target[slot]!.id, benchmark: original.benchmark + 1000 };
      return days;
    });
    expect(rules).toContain('semantic duplicate');
  });

  it('the same matchup inside the cooldown is flagged even with a different stat', () => {
    const rules = rulesFor((days) => {
      const original = firstOf(days, 'more', 0);
      if (original.mechanic !== 'more') throw new Error('unreachable');
      const otherStat = STATS[original.league].find((stat) => stat.key !== original.stat)!;
      const target = days[5]!.manifest.rounds[original.league];
      const slot = target.findIndex((question) => question.mechanic === 'more');
      target[slot] = { ...original, id: target[slot]!.id, stat: otherStat.key, unit: otherStat.unit, key: 'x' };
      return days;
    });
    expect(rules).toContain('matchup cooldown');
  });

  it('equal totals, a benchmark equal to the total and tied options are flagged', () => {
    expect(
      rulesFor((days) => {
        const question = firstOf(days, 'more');
        if (question.mechanic === 'more') question.b.value = question.a.value;
        return days;
      }),
    ).toContain('unique correct answer');
    expect(
      rulesFor((days) => {
        const question = firstOf(days, 'line');
        if (question.mechanic === 'line') question.benchmark = question.subject.value;
        return days;
      }),
    ).toContain('unique correct answer');
    expect(
      rulesFor((days) => {
        const question = firstOf(days, 'closest');
        if (question.mechanic === 'closest') question.options = [question.subject.value - 5, question.subject.value + 5, question.subject.value + 15];
        return days;
      }),
    ).toContain('unique correct answer');
  });

  it('a number without a source record, and a mixed round missing a league, are flagged', () => {
    expect(
      rulesFor((days) => {
        const question = firstOf(days, 'line');
        if (question.mechanic === 'line') question.subject.id = 'nobody';
        return days;
      }),
    ).toContain('source completeness');
    expect(
      rulesFor((days) => {
        const mixed = days[0]!.manifest.rounds.mixed;
        const nhl = days[0]!.manifest.rounds.nhl;
        mixed.forEach((question, i) => {
          mixed[i] = { ...nhl[i]!, id: question.id };
        });
        return days;
      }),
    ).toContain('mixed coverage');
    expect(
      rulesFor((days) => {
        const question = firstOf(days, 'closest');
        if (question.mechanic === 'closest') question.subject.value += 1;
        return days;
      }),
    ).toContain('value');
  });

  it('uses every fact record key at most once in the store', () => {
    expect(new Set(facts.records.map(recordKey)).size).toBe(facts.records.length);
  });
});
