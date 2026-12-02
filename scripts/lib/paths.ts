import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Every content location, relative to one root so tests can run in a temp folder. */
export interface ContentPaths {
  root: string;
  factsDir: string;
  ledger: string;
  blocklist: string;
  batchesDir: string;
  /** Served to the browser. */
  daysDir: string;
  index: string;
  extrasDir: string;
}

export function contentPaths(root: string = REPO_ROOT): ContentPaths {
  return {
    root,
    factsDir: join(root, 'content', 'facts'),
    ledger: join(root, 'content', 'ledger.json'),
    blocklist: join(root, 'content', 'blocklist.json'),
    batchesDir: join(root, 'content', 'batches'),
    daysDir: join(root, 'public', 'data', 'days'),
    index: join(root, 'public', 'data', 'index.json'),
    extrasDir: join(root, 'public', 'data', 'extras'),
  };
}

export function dayFile(paths: ContentPaths, day: string): string {
  return join(paths.daysDir, `${day}.json`);
}

export function extrasFile(paths: ContentPaths, id: string, name: string): string {
  return join(paths.extrasDir, id, `${name}.json`);
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** One stable serialization for every generated JSON file: 2 spaces, LF, trailing newline. */
export function stableJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

export function readJsonIfExists<T>(file: string): T | null {
  return existsSync(file) ? readJson<T>(file) : null;
}

export function writeText(file: string, text: string, options: { exclusive?: boolean } = {}): void {
  mkdirSync(dirname(file), { recursive: true });
  // 'wx' refuses to overwrite: published day files are written exactly once.
  writeFileSync(file, text, { encoding: 'utf8', flag: options.exclusive ? 'wx' : 'w' });
}
