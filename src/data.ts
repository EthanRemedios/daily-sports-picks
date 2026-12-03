import { ROUNDS } from './shared/catalog';
import { isDay } from './shared/dates';
import type { ExtrasFile } from './shared/extras';
import type { GameFile } from './shared/games';
import type { GridBank } from './shared/grid';
import { isPickLeague, isPickSpan, type DailyIndex } from './shared/picks';
import type { DayIndex, DayManifest } from './shared/types';

/**
 * The browser only ever downloads two kinds of data file: the index of
 * published days (a short list of dates) and the single day being played.
 * Both live next to the page and are plain static JSON.
 */

const DATA_BASE = 'data/';

export class LoadError extends Error {
  constructor(
    message: string,
    readonly missing: boolean,
  ) {
    super(message);
    this.name = 'LoadError';
  }
}

async function getJson(path: string, revalidate: boolean): Promise<unknown> {
  let response: Response;
  try {
    // A relative address: the browser resolves it next to the page, wherever the site is hosted.
    // The index changes when a batch is appended, so always revalidate it.
    // Day files never change, so the normal cache is right for them.
    response = await fetch(DATA_BASE + path, { cache: revalidate ? 'no-cache' : 'default', credentials: 'omit' });
  } catch {
    throw new LoadError('The connection dropped before the lineup loaded.', false);
  }
  if (response.status === 404) throw new LoadError('That file is not published.', true);
  if (!response.ok) throw new LoadError(`The server answered ${response.status}.`, false);
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new LoadError('The lineup file could not be read.', false);
  }
}

let indexRequest: Promise<DayIndex> | null = null;
const dayRequests = new Map<string, Promise<DayManifest>>();

export function loadIndex(): Promise<DayIndex> {
  if (!indexRequest) {
    indexRequest = getJson('index.json', true).then((raw) => {
      const index = raw as Partial<DayIndex>;
      if (index.v !== 1 || !Array.isArray(index.days) || !index.days.every(isDay)) {
        throw new LoadError('The list of published days could not be read.', false);
      }
      const extras = Array.isArray(index.extras) ? index.extras.filter((ref) => typeof ref?.id === 'string' && isDay(ref?.from)) : [];
      return { v: 1, days: [...index.days].sort(), extras } satisfies DayIndex;
    });
    // A failed load should be retried on the next attempt, not cached.
    indexRequest.catch(() => {
      indexRequest = null;
    });
  }
  return indexRequest;
}

export function loadDay(day: string): Promise<DayManifest> {
  let request = dayRequests.get(day);
  if (!request) {
    request = getJson(`days/${day}.json`, false).then((raw) => {
      const manifest = raw as Partial<DayManifest>;
      const rounds = manifest.rounds;
      const complete =
        manifest.v === 1 &&
        manifest.date === day &&
        rounds !== undefined &&
        ROUNDS.every((round) => Array.isArray(rounds[round]) && rounds[round].length > 0);
      if (!complete) throw new LoadError('The lineup file could not be read.', false);
      return manifest as DayManifest;
    });
    request.catch(() => {
      dayRequests.delete(day);
    });
    dayRequests.set(day, request);
  }
  return request;
}

const extrasRequests = new Map<string, Promise<unknown>>();

/**
 * One file of the arcade data ("arcade", "mystery" or "party") for a version.
 * Fetched only when a mode that needs it is opened.
 */
export function loadExtras<T extends { v: number; id: string }>(id: string, file: ExtrasFile): Promise<T> {
  const key = `${id}/${file}`;
  let request = extrasRequests.get(key) as Promise<T> | undefined;
  if (!request) {
    request = getJson(`extras/${id}/${file}.json`, false).then((raw) => {
      const data = raw as Partial<T>;
      if (data.v !== 1 || data.id !== id) throw new LoadError('The game file could not be read.', false);
      return data as T;
    });
    request.catch(() => {
      extrasRequests.delete(key);
    });
    extrasRequests.set(key, request);
  }
  return request;
}

let dailyIndexRequest: Promise<DailyIndex> | null = null;

/** The published versions of the daily-game lists. A site without them gets an empty list. */
export function loadDailyIndex(): Promise<DailyIndex> {
  if (!dailyIndexRequest) {
    dailyIndexRequest = getJson('daily/index.json', true)
      .then((raw) => {
        const index = raw as Partial<DailyIndex>;
        const versions = Array.isArray(index.versions) ? index.versions.filter((ref) => typeof ref?.id === 'string' && /^[a-z0-9]{1,8}$/.test(ref.id) && isDay(ref?.from)) : [];
        return { v: 1, versions } satisfies DailyIndex;
      })
      .catch((error: unknown) => {
        if (error instanceof LoadError && error.missing) return { v: 1, versions: [] } satisfies DailyIndex;
        throw error;
      });
    dailyIndexRequest.catch(() => {
      dailyIndexRequest = null;
    });
  }
  return dailyIndexRequest;
}

/** One daily game's list for one pick ("nhl-5"). */
export function loadDaily<T extends { v: number; id: string }>(id: string, game: GameFile | 'statline' | 'rare', key: string): Promise<T> {
  const [league, span] = key.split('-');
  if (!isPickLeague(league) || !isPickSpan(span)) return Promise.reject(new LoadError('That pick is not published.', true));
  const path = `daily/${id}/${game}/${key}.json`;
  let request = extrasRequests.get(path) as Promise<T> | undefined;
  if (!request) {
    request = getJson(path, false).then((raw) => {
      const data = raw as Partial<T>;
      if (data.v !== 1 || data.id !== id) throw new LoadError('The game file could not be read.', false);
      return data as T;
    });
    request.catch(() => {
      extrasRequests.delete(path);
    });
    extrasRequests.set(path, request);
  }
  return request;
}

/** The Big Board question bank of a daily version. */
export function loadGrid(id: string): Promise<GridBank> {
  const path = `daily/${id}/grid.json`;
  let request = extrasRequests.get(path) as Promise<GridBank> | undefined;
  if (!request) {
    request = getJson(path, false).then((raw) => {
      const bank = raw as Partial<GridBank>;
      if (bank.v !== 1 || bank.id !== id || !Array.isArray(bank.questions) || !Array.isArray(bank.categories)) throw new LoadError('The game file could not be read.', false);
      return bank as GridBank;
    });
    request.catch(() => {
      extrasRequests.delete(path);
    });
    extrasRequests.set(path, request);
  }
  return request;
}

/** Forget everything fetched. Used by "Try again". */
export function resetData(): void {
  indexRequest = null;
  dailyIndexRequest = null;
  dayRequests.clear();
  extrasRequests.clear();
}
