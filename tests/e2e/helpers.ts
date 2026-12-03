import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { QUESTIONS_PER_ROUND, type RoundId } from '../../src/shared/catalog';
import { addDays } from '../../src/shared/dates';
import { choiceCount, correctChoice } from '../../src/shared/evaluate';
import type { DayIndex, DayManifest, Question } from '../../src/shared/types';
import { dayOffset } from '../../src/shared/games';
import type { DailyIndex } from '../../src/shared/picks';
import type { RarePrompt, RareSet } from '../../src/shared/rare';
import type { StatLinePuzzle, StatLineSet } from '../../src/shared/statline';

/** Everything is read from dist/, the same files the browser gets. */
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

export const index = JSON.parse(readFileSync(join(DIST, 'data', 'index.json'), 'utf8')) as DayIndex;
export const FIRST_DAY = index.days[0] as string;
export const LAST_DAY = index.days.at(-1) as string;
/** The day most tests treat as "today": the third published day, mid-afternoon UTC. */
export const TODAY = addDays(FIRST_DAY, 2);
export const NOW = `${TODAY}T15:00:00Z`;

export function readDay(day: string): DayManifest {
  return JSON.parse(readFileSync(join(DIST, 'data', 'days', `${day}.json`), 'utf8')) as DayManifest;
}

export function questionsOf(day: string, round: RoundId): Question[] {
  return readDay(day).rounds[round];
}

export function distHtml(): string {
  return readFileSync(join(DIST, 'index.html'), 'utf8');
}

/** Set the browser's clock, then open a page. The app only ever sees this time. */
export async function openAt(page: Page, iso: string, path = './'): Promise<void> {
  await page.clock.install({ time: new Date(iso) });
  await page.goto(path);
}

/**
 * Wait until everything that moves has stopped: entrances, reveals, counting numbers. Anything
 * measured on screen is measured after this. The two-frame flame never stops and is left out.
 */
export async function settled(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

/** What the game has saved in this browser, parsed. Null when nothing is saved. */
export async function saved(page: Page): Promise<{ days: Record<string, { done?: Record<string, { score: number; max: number; on: string }>; state?: Record<string, unknown> }>; totals: Record<string, { played: number; best: number }>; active: string[]; bestStreak: number; packs: Record<string, number[]> } | null> {
  return page.evaluate(() => JSON.parse(window.localStorage.getItem('dsp.v1') ?? 'null'));
}

/** Open one of the lineup's tabs: daily, arcade or party. */
export async function tab(page: Page, id: 'daily' | 'arcade' | 'party'): Promise<void> {
  await page.locator(`[data-tab="${id}"]`).click();
  await expect(page.locator(`[data-panel="${id}"]`)).toBeVisible();
}

export function right(question: Question): number {
  return correctChoice(question);
}

export function wrong(question: Question): number {
  return (correctChoice(question) + 1) % choiceCount(question);
}

export async function choose(page: Page, choice: number): Promise<void> {
  await page.locator(`.choice[data-choice="${choice}"]`).click();
  await expect(page.locator('.reveal')).toBeVisible();
}

/** Step past the short pause that stops a double tap from skipping the reveal, then go on. */
export async function next(page: Page): Promise<void> {
  await page.clock.fastForward(500);
  await page.locator('[data-next]').click();
}

/** Play a whole round. `picks` says, per question, whether to answer correctly. */
export async function playRound(page: Page, questions: Question[], picks: boolean[]): Promise<void> {
  expect(picks, 'one pick per question').toHaveLength(questions.length);
  for (let i = 0; i < questions.length; i += 1) {
    await expect(page.locator('.round')).toHaveAttribute('data-question', String(i + 1));
    const question = questions[i] as Question;
    await choose(page, picks[i] ? right(question) : wrong(question));
    await next(page);
  }
  await expect(page.locator('.result')).toBeVisible();
}

/** Pick patterns for a round, as long as a round is. */
export const ROUND_SIZE = QUESTIONS_PER_ROUND;
export const ALL_RIGHT: boolean[] = Array<boolean>(ROUND_SIZE).fill(true);
export const ALL_WRONG: boolean[] = Array<boolean>(ROUND_SIZE).fill(false);
/** right, wrong, right, right, wrong */
export const MIXED_PICKS: boolean[] = [true, false, true, true, false];

/** What a result should show for a set of picks: the score, and the share squares. */
export function scoreOf(picks: readonly boolean[]): number {
  return picks.filter(Boolean).length;
}
export function shareSquares(picks: readonly boolean[]): string {
  return picks.map((hit) => (hit ? '🟩' : '⬛')).join('');
}
export function shareScore(picks: readonly boolean[]): string {
  return `${scoreOf(picks)}/${picks.length}`;
}

export function roundPath(day: string, round: RoundId): string {
  return `./?day=${day}&round=${round}`;
}

// ---------------------------------------------------------------- daily games


export const DAILY = (JSON.parse(readFileSync(join(DIST, 'data', 'daily', 'index.json'), 'utf8')) as DailyIndex).versions[0]!;

/** One daily list as the browser gets it: a game's file for a pick ("all-all" unless said). */
export function dailyList<T>(game: string, key = 'all-all'): T {
  return JSON.parse(readFileSync(join(DIST, 'data', 'daily', DAILY.id, game, `${key}.json`), 'utf8')) as T;
}

/** The address a daily game settles on: its pick and its day. */
export function pinned(mode: string, day = TODAY, key = 'all-all'): string {
  const [league, span] = key.split('-');
  return `?mode=${mode}&league=${league}&span=${span}&day=${day}`;
}

/** The day's Stat Line for a pick, with the answer's name and every name that can be typed. */
export function statlineOn(day = TODAY, key = 'all-all'): { puzzle: StatLinePuzzle; answer: string; names: string[] } {
  const set = dailyList<StatLineSet>('statline', key);
  const puzzle = set.puzzles[dayOffset(day, DAILY.from, set.puzzles.length)]!;
  const names = set.names[puzzle.league]!;
  return { puzzle, answer: names[puzzle.answer]!, names };
}

export function rareOn(day = TODAY, key = 'all-all'): { prompts: RarePrompt[]; names: Partial<Record<string, string[]>> } {
  const set = dailyList<RareSet>('rare', key);
  return { prompts: set.days[dayOffset(day, DAILY.from, set.days.length)]!, names: set.names };
}

/** Type a name and pick it from the list under the box. */
export async function typeName(page: Page, names: readonly string[], name: string): Promise<void> {
  const index = names.indexOf(name);
  expect(index, name).toBeGreaterThanOrEqual(0);
  await page.locator('[data-guess]').fill(name);
  await page.locator(`[data-suggest="${index}"]`).click();
}

/** Play the day's Stat Line: `misses` wrong names first, then the right one (or none, if misses is 6). */
export async function playStatLine(page: Page, misses: number, key = 'all-all'): Promise<void> {
  const { answer, names } = statlineOn(TODAY, key);
  const wrong = names.filter((name) => name !== answer).slice(0, misses);
  for (const name of wrong) await typeName(page, names, name);
  if (misses < 6) await typeName(page, names, answer);
  await expect(page.locator('.result--statline')).toBeVisible();
}
