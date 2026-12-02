import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { addDays, dayRange, isDay } from '../../src/shared/dates';
import type { DayIndex, DayManifest } from '../../src/shared/types';
import { EXTRAS_FILES, type ExtrasRef } from '../../src/shared/extras';
import { buildExtras, serializeExtras, type ExtrasBundle } from './extras';
import { loadFacts, type FactStore } from './facts';
import { EMPTY_BLOCKLIST, generate, type Blocklist, type Relaxation } from './generate';
import { allQuestions, dailyKeys, latestExtras, ledgerDay, loadLedger, serializeLedger, type Ledger, type LedgerExtras } from './ledger';
import { dayFile, extrasFile, readJsonIfExists, sha256, stableJson, writeText, type ContentPaths } from './paths';
import { batchReport, extrasReport } from './report';
import { reservations } from './reserve';
import { formatIssues, readIndex, readPublished, readPublishedExtras, validateContent, type Issue, type PublishedDay, type PublishedExtras } from './validate';

export interface ContentConfig {
  /** Changing the seed changes future days only. */
  seed: string;
  /** First date of the very first batch (UTC). */
  launchDay: string;
  /** Days added by one run when --days is not given. */
  batchDays: number;
}

export interface AppendOptions {
  paths: ContentPaths;
  /** First new date. Default: the day after the last published date, or config.launchDay. */
  start?: string;
  /** Number of new dates. Default: config.batchDays. */
  days?: number;
  /** Build and check everything, write nothing. */
  dryRun?: boolean;
  seed?: string;
  /** Use these facts instead of content/facts (tests). */
  facts?: FactStore;
}

export interface AppendResult {
  dates: string[];
  manifests: DayManifest[];
  report: string;
  relaxations: Relaxation[];
  written: string[];
  coverageEnd: string;
}

export class ContentError extends Error {
  constructor(
    message: string,
    readonly issues: Issue[] = [],
  ) {
    super(message);
    this.name = 'ContentError';
  }
}

export function configFile(paths: ContentPaths): string {
  return join(paths.root, 'content', 'config.json');
}

export function loadConfig(paths: ContentPaths): ContentConfig {
  const config = readJsonIfExists<ContentConfig>(configFile(paths));
  if (!config) throw new Error(`Missing ${configFile(paths)}`);
  if (!config.seed || !isDay(config.launchDay) || !(config.batchDays > 0)) {
    throw new Error(`${configFile(paths)} needs "seed", a valid "launchDay" and a positive "batchDays"`);
  }
  return config;
}

export function loadBlocklist(paths: ContentPaths): Blocklist {
  const stored = readJsonIfExists<Partial<Blocklist>>(paths.blocklist);
  return { ...EMPTY_BLOCKLIST, ...(stored ?? {}) };
}

/**
 * Append new dates. Existing day files are read and checked, never rewritten.
 * Either every new file is valid and gets written, or nothing is.
 */
export function appendDays(options: AppendOptions): AppendResult {
  const { paths } = options;
  const config = loadConfig(paths);
  const facts = options.facts ?? loadFacts(paths);
  const ledger = loadLedger(paths);
  const published = readPublished(paths);
  const index = readIndex(paths);
  const extras = readPublishedExtras(paths);

  // The past must be intact before anything is added to it.
  const before = validateContent({ days: published, index, ledger, facts, extras });
  if (before.issues.length > 0) {
    throw new ContentError(
      `Published content has ${before.issues.length} problems. Fix them before appending:\n${formatIssues(before.issues)}`,
      before.issues,
    );
  }

  const last = published.at(-1)?.day ?? null;
  const start = options.start ?? (last ? addDays(last, 1) : config.launchDay);
  const count = options.days ?? config.batchDays;
  if (!isDay(start)) throw new ContentError(`--start must be a date like 2026-12-01, got "${start}"`);
  if (!Number.isInteger(count) || count < 1) throw new ContentError(`--days must be a whole number above zero, got "${count}"`);
  if (last && start !== addDays(last, 1)) {
    throw new ContentError(
      start <= last
        ? `${start} is already published (coverage ends ${last}). Published days are never regenerated.`
        : `${start} would leave a gap after ${last}. Start at ${addDays(last, 1)} so every date has a lineup.`,
    );
  }
  const dates = dayRange(start, count);
  for (const day of dates) {
    if (existsSync(dayFile(paths, day))) throw new ContentError(`${dayFile(paths, day)} already exists and will not be overwritten.`);
  }

  const { manifests, relaxations } = generate({
    facts,
    ledger,
    blocklist: loadBlocklist(paths),
    reserved: reservations(extras, index?.extras),
    seed: options.seed ?? config.seed,
    days: dates,
  });

  const added: PublishedDay[] = manifests.map((manifest) => ({ day: manifest.date, text: stableJson(manifest), manifest }));
  const nextLedger: Ledger = { ...ledger, days: { ...ledger.days } };
  for (const day of added) nextLedger.days[day.day] = ledgerDay(day.manifest, sha256(day.text));
  const all = [...published, ...added];
  const nextIndex: DayIndex = { ...(index ?? { v: 1 }), v: 1, days: all.map((day) => day.day) };

  const after = validateContent({ days: all, index: nextIndex, ledger: nextLedger, facts, extras });
  const report = batchReport({
    manifests,
    facts,
    issues: after.issues,
    relaxations,
    publishedDays: after.days,
    publishedQuestions: after.questions,
  });
  if (after.issues.length > 0) {
    throw new ContentError(
      `The new batch breaks ${after.issues.length} content rules, so nothing was written:\n${formatIssues(after.issues)}`,
      after.issues,
    );
  }

  const written: string[] = [];
  if (!options.dryRun) {
    for (const day of added) {
      const file = dayFile(paths, day.day);
      writeText(file, day.text, { exclusive: true });
      written.push(file);
    }
    writeText(paths.ledger, serializeLedger(nextLedger));
    writeText(paths.index, stableJson(nextIndex));
    const reportFile = join(paths.batchesDir, `${dates[0]}_${dates.at(-1)}.md`);
    writeText(reportFile, report);
    written.push(paths.ledger, paths.index, reportFile);
  }

  return { dates, manifests, report, relaxations, written, coverageEnd: dates.at(-1) as string };
}

export interface ExtrasOptions {
  paths: ContentPaths;
  /** First UTC day the new version applies to. The first version defaults to the launch day. */
  from?: string;
  dryRun?: boolean;
  seed?: string;
  facts?: FactStore;
}

export interface ExtrasResult {
  id: string;
  from: string;
  bundle: ExtrasBundle;
  report: string;
  written: string[];
}

/**
 * Publish the next version of the arcade data. Earlier versions stay exactly
 * as they are and keep serving the dates they were published for.
 */
export function publishExtras(options: ExtrasOptions): ExtrasResult {
  const { paths } = options;
  const config = loadConfig(paths);
  const facts = options.facts ?? loadFacts(paths);
  const ledger = loadLedger(paths);
  const published = readPublished(paths);
  const index = readIndex(paths);
  const existing = readPublishedExtras(paths);

  const before = validateContent({ days: published, index, ledger, facts, extras: existing });
  // A current version that no longer matches the facts is the usual reason to publish a new one, so it does not block.
  const blocking = before.issues.filter((issue) => !(issue.where.startsWith('extras') && issue.rule !== 'immutability' && issue.rule !== 'ledger'));
  if (blocking.length > 0) {
    throw new ContentError(`Published content has ${blocking.length} problems. Fix them first:\n${formatIssues(blocking)}`, blocking);
  }

  const previous = latestExtras(ledger);
  const id = `v${Object.keys(ledger.extras ?? {}).length + 1}`;
  const from = options.from ?? (previous ? undefined : config.launchDay);
  if (!from || !isDay(from)) throw new ContentError('--from must be the first UTC day the new version applies to, like 2027-03-01.');
  if (previous && from <= previous.entry.from) {
    throw new ContentError(`${from} is not after ${previous.entry.from}, the day ${previous.id} took over. A new version can only apply to later days.`);
  }

  const bundle = buildExtras({ facts, usedKeys: dailyKeys(ledger), id, seed: options.seed ?? config.seed });
  const text = serializeExtras(bundle);
  const entry: LedgerExtras = {
    from,
    through: bundle.through,
    files: Object.fromEntries(EXTRAS_FILES.map((name) => [name, sha256(text[name])])),
    arcade: bundle.arcade.questions.map((question) => ({ id: question.id, key: question.key })),
  };
  const nextLedger: Ledger = { ...ledger, extras: { ...(ledger.extras ?? {}), [id]: entry } };
  const refs: ExtrasRef[] = [...(index?.extras ?? []), { id, from }];
  const nextIndex: DayIndex = { v: 1, days: index?.days ?? [], extras: refs };
  const nextExtras: PublishedExtras[] = [...existing, { id, files: text }];

  const after = validateContent({ days: published, index: nextIndex, ledger: nextLedger, facts, extras: nextExtras });
  const report = extrasReport(id, from, bundle, after.issues);
  if (after.issues.length > 0) {
    throw new ContentError(`The new arcade data breaks ${after.issues.length} content rules, so nothing was written:\n${formatIssues(after.issues)}`, after.issues);
  }

  const written: string[] = [];
  if (!options.dryRun) {
    for (const name of EXTRAS_FILES) {
      const file = extrasFile(paths, id, name);
      writeText(file, text[name], { exclusive: true });
      written.push(file);
    }
    writeText(paths.ledger, serializeLedger(nextLedger));
    writeText(paths.index, stableJson(nextIndex));
    const reportFile = join(paths.batchesDir, `extras-${id}.md`);
    writeText(reportFile, report);
    written.push(paths.ledger, paths.index, reportFile);
  }
  return { id, from, bundle, report, written };
}

export function countQuestions(manifests: readonly DayManifest[]): number {
  return manifests.reduce((total, manifest) => total + allQuestions(manifest).length, 0);
}
