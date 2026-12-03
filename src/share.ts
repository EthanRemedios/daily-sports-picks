import { ROUND_NAME, type RoundId } from './shared/catalog';
import { formatDayShort } from './shared/dates';

export const SITE_NAME = 'The Daily Tally';

const HIT = '🟩';
const MISS = '⬛';

export interface ShareInput {
  round: RoundId;
  day: string;
  /** One entry per question, in order: true when answered correctly. */
  results: readonly boolean[];
  /** Exact challenge link for this day and round. */
  url: string;
}

/** Title, date, one line of result, link: the shape of everything this game shares. */
export function shareLines(title: string, day: string, result: string, url: string): string {
  return [`${SITE_NAME}: ${title}`, formatDayShort(day), result, url].join('\n');
}

/** Name the pick a daily game was played with on the share's first line: "Deep Cuts (NHL · Last 5)". */
export function taggedShare(text: string, tag: string): string {
  if (!tag) return text;
  const [first, ...rest] = text.split('\n');
  return [`${first} (${tag})`, ...rest].join('\n');
}

/**
 * The text people paste into a group chat. It names the league and date, shows
 * one square per question without giving any answer away, and ends with the
 * link that opens the same questions.
 */
export function buildShareText(input: ShareInput): string {
  const score = input.results.filter(Boolean).length;
  const squares = input.results.map((hit) => (hit ? HIT : MISS)).join('');
  return shareLines(ROUND_NAME[input.round], input.day, `${squares} ${score}/${input.results.length}`, input.url);
}

/** The day's themed special: the pack's name, and one square per question. */
export function specialShareText(day: string, pack: string, results: readonly boolean[], url: string): string {
  const squares = results.map((hit) => (hit ? HIT : MISS)).join('');
  return shareLines(`${pack} special`, day, `${squares} ${results.filter(Boolean).length}/${results.length}`, url);
}

/** A set from a pack. Packs are not tied to a date, so there is no date line. */
export function packShareText(pack: string, set: number, results: readonly boolean[], url: string): string {
  const squares = results.map((hit) => (hit ? HIT : MISS)).join('');
  return [`${SITE_NAME}: ${pack}, set ${set}`, `${squares} ${results.filter(Boolean).length}/${results.length}`, url].join('\n');
}

/** Sudden Death: how many in a row. Nothing about which questions. */
export function streakShareText(day: string, streak: number, url: string): string {
  return shareLines('Sudden Death', day, `🔥 ${streak} in a row`, url);
}

/** Blitz: correct answers and the length of the clock. */
export function blitzShareText(day: string, correct: number, seconds: number, url: string): string {
  return shareLines('Blitz', day, `⏱️ ${correct} right in ${seconds} seconds`, url);
}

/** Mystery Player: the outcome and what it cost, never the name. */
export function mysteryShareText(day: string, league: string, solved: boolean, points: number, clues: number, url: string): string {
  const cost = clues === 1 ? '1 clue' : `${clues} clues`;
  const result = solved ? `🕵️ Solved for ${points} points, using ${cost}` : `🕵️ Not solved, after ${cost}`;
  return shareLines(`Mystery Player (${league})`, day, result, url);
}

/** Deep Cuts: where each answer finished, never who it was. `places` holds a place, or null for a miss, per league. */
export function cutsShareText(day: string, places: ReadonlyArray<{ league: string; place: number | null }>, points: number, url: string): string {
  const line = places.map((entry) => `${entry.league} ${entry.place === null ? '✖️' : `#${entry.place}`}`).join(' · ');
  return shareLines('Deep Cuts', day, `⛏️ ${line} · ${points} points`, url);
}

const SQUAD_SQUARES = ['🟦', '🟩', '🟧', '🟪'];

/** Squads: one row of squares per guess, colored by the group each name belonged to. No names, no headings. */
export function squadsShareText(day: string, guesses: ReadonlyArray<readonly number[]>, solved: number, mistakes: number, url: string): string {
  const rows = guesses.map((guess) => guess.map((group) => SQUAD_SQUARES[group] ?? MISS).join(''));
  const summary = solved === 4 ? `Solved with ${mistakes === 0 ? 'no mistakes' : mistakes === 1 ? '1 mistake' : `${mistakes} mistakes`}` : `${solved} of 4 groups`;
  return shareLines('Squads', day, [...rows, summary].join('\n'), url);
}

/** Blind Rank: one square per slot. */
export function rankShareText(day: string, results: readonly boolean[], url: string): string {
  const squares = results.map((hit) => (hit ? HIT : MISS)).join('');
  return shareLines('Blind Rank', day, `${squares} ${results.filter(Boolean).length}/${results.length}`, url);
}

/** Bust: how close, and with how many cards. */
export function bustShareText(day: string, total: string, target: string, cards: number, bust: boolean, url: string): string {
  const result = bust ? `💥 Bust at ${total} of ${target}` : `🎯 ${total} of ${target} with ${cards === 1 ? '1 card' : `${cards} cards`}`;
  return shareLines('Bust', day, result, url);
}

/** Stat Line: a square per guess, red for a miss and green for the name. Never the player. */
export function statlineShareText(day: string, guesses: number, solved: boolean, limit: number, url: string): string {
  const row = `${'🟥'.repeat(solved ? guesses - 1 : guesses)}${solved ? '🟩' : ''}${'⬜'.repeat(limit - guesses)}`;
  return shareLines('Stat Line', day, `📊 ${row} ${solved ? `${guesses}/${limit}` : `X/${limit}`}`, url);
}

const RARE_SQUARES = ['🟦', '🟩', '🟪', '🟨'] as const;

/** Rare Finds: one square per prompt by how rare the answer was, ⬛ for none, and the points. */
export function rareShareText(day: string, rarities: ReadonlyArray<number | null>, points: number, url: string): string {
  const row = rarities.map((rarity) => (rarity === null ? '⬛' : RARE_SQUARES[rarity] ?? '⬛')).join('');
  return shareLines('Rare Finds', day, `${row} ${points} points`, url);
}

const PLATE_SQUARES = { place: '🟩', name: '🟨', none: '⬛' } as const;

/** Nameplate: the grid of marks, never a letter. */
export function nameplateShareText(day: string, rows: ReadonlyArray<ReadonlyArray<'place' | 'name' | 'none'>>, solved: boolean, limit: number, url: string): string {
  const grid = rows.map((row) => row.map((mark) => PLATE_SQUARES[mark]).join(''));
  return shareLines('Nameplate', day, [...grid, `${solved ? rows.length : 'X'}/${limit}`].join('\n'), url);
}

export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'manual';

interface ShareEnvironment {
  share?: (data: { text: string }) => Promise<void>;
  writeText?: (text: string) => Promise<void>;
}

function environment(): ShareEnvironment {
  const nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator;
  return {
    share: typeof nav?.share === 'function' ? (data) => nav.share(data) : undefined,
    writeText: typeof nav?.clipboard?.writeText === 'function' ? (text) => nav.clipboard.writeText(text) : undefined,
  };
}

export function canShareNatively(): boolean {
  return environment().share !== undefined;
}

/**
 * Native share sheet first. If there is none, or it fails for any reason other
 * than the person closing it, copy to the clipboard. If that is unavailable
 * too (for example on plain http), report 'manual' so the page can show the
 * text for the person to copy themselves.
 */
export async function shareText(text: string, preferNative: boolean, env: ShareEnvironment = environment()): Promise<ShareOutcome> {
  if (preferNative && env.share) {
    try {
      await env.share({ text });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      // Anything else: fall through to copying.
    }
  }
  if (env.writeText) {
    try {
      await env.writeText(text);
      return 'copied';
    } catch {
      // Permission denied or insecure context: fall through.
    }
  }
  return 'manual';
}
