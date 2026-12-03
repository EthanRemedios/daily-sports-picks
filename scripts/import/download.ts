import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { utcDay } from '../../src/shared/dates';
import { sha256 } from '../lib/paths';

/**
 * Downloads are cached under .cache/sources (not committed). The cache index
 * remembers when each file was fetched; that date is the "retrieved" date
 * written into every fact that came from the file.
 */

export interface CachedFile {
  url: string;
  path: string;
  /** UTC date the file was downloaded. */
  retrieved: string;
  sha256: string;
  bytes: number;
}

export interface DownloadOptions {
  cacheDir: string;
  /** Re-download even when a cached copy exists. */
  refresh?: boolean;
  /** Never touch the network; fail if a file is not cached. */
  offline?: boolean;
  log?: (line: string) => void;
}

interface CacheIndex {
  files: Record<string, Omit<CachedFile, 'path' | 'url'> & { file: string }>;
}

const ALLOWED_HOSTS = new Set(['github.com', 'raw.githubusercontent.com']);

function indexPath(cacheDir: string): string {
  return join(cacheDir, 'index.json');
}

function loadIndex(cacheDir: string): CacheIndex {
  const file = indexPath(cacheDir);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as CacheIndex) : { files: {} };
}

function saveIndex(cacheDir: string, index: CacheIndex): void {
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(indexPath(cacheDir), `${JSON.stringify(index, null, 2)}\n`);
}

function cacheName(url: string): string {
  const parsed = new URL(url);
  return parsed.pathname.replace(/^\/+/, '').replace(/[^A-Za-z0-9._-]+/g, '__');
}

async function fetchWithRetry(url: string, attempts = 4): Promise<Buffer> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, { redirect: 'follow' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((done) => setTimeout(done, 750 * attempt));
    }
  }
  throw new Error(`Could not download ${url}: ${String(lastError)}`);
}

export async function fetchCached(url: string, options: DownloadOptions): Promise<CachedFile> {
  const host = new URL(url).hostname;
  if (!ALLOWED_HOSTS.has(host)) throw new Error(`Refusing to download from unexpected host: ${host}`);

  const index = loadIndex(options.cacheDir);
  const name = cacheName(url);
  const path = join(options.cacheDir, name);
  const known = index.files[url];

  if (known && existsSync(path) && !options.refresh) {
    return { url, path, retrieved: known.retrieved, sha256: known.sha256, bytes: known.bytes };
  }
  if (options.offline) {
    throw new Error(`Offline mode: ${url} is not in the cache (${options.cacheDir}).`);
  }

  options.log?.(`  fetch ${url}`);
  const body = await fetchWithRetry(url);
  if (body.length === 0) throw new Error(`Downloaded an empty file from ${url}`);
  mkdirSync(options.cacheDir, { recursive: true });
  writeFileSync(path, body);

  const entry = { file: name, retrieved: utcDay(Date.now()), sha256: sha256(body), bytes: body.length };
  // Re-read the index so parallel downloads do not overwrite each other's entries.
  const fresh = loadIndex(options.cacheDir);
  fresh.files[url] = entry;
  saveIndex(options.cacheDir, fresh);
  return { url, path, retrieved: entry.retrieved, sha256: entry.sha256, bytes: entry.bytes };
}

export function readCached(file: CachedFile): string {
  return readFileSync(file.path, 'utf8');
}

/** Run async jobs a few at a time, keeping results in input order. */
export async function inBatches<T, R>(items: readonly T[], size: number, job: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const i = cursor;
      cursor += 1;
      results[i] = await job(items[i] as T);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return results;
}
