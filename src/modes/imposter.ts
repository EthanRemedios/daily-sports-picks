import type { PartyGroup, PartyWord } from '../shared/extras';

/**
 * Imposter: a pass-the-phone party game. Everyone gets the same secret word
 * except the imposters, who only get a hint. Players take turns saying one
 * clue word about it, then vote on who was bluffing.
 */
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
/** With fewer than this, two imposters would be half the table or more. */
export const TWO_IMPOSTERS_FROM = 5;
export const NAME_LIMIT = 12;
/** How long a name must be held before the card turns over. Stops a stray tap from showing a secret. */
export const HOLD_MS = 350;

export type WordGroup = PartyGroup | 'any';

export const WORD_GROUPS: ReadonlyArray<{ id: WordGroup; name: string }> = [
  { id: 'any', name: 'Anything' },
  { id: 'nhl', name: 'NHL players' },
  { id: 'nba', name: 'NBA players' },
  { id: 'nfl', name: 'NFL players' },
  { id: 'teams', name: 'Teams' },
  { id: 'talk', name: 'Sports talk' },
];

export interface PartySetup {
  names: string[];
  imposters: number;
  group: WordGroup;
}

export interface Deal {
  word: PartyWord;
  /** One entry per player: true for an imposter. */
  imposter: boolean[];
  /** Index of the player who gives the first clue. */
  starter: number;
}

export function maxImposters(players: number): number {
  return players >= TWO_IMPOSTERS_FROM ? 2 : 1;
}

/** Blank names fall back to "Player 2"; two people with one name get a number so cards cannot be mixed up. */
export function cleanNames(names: readonly string[]): string[] {
  const out: string[] = [];
  names.forEach((raw, i) => {
    const base = raw.replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT).trim() || `Player ${i + 1}`;
    let name = base;
    let n = 2;
    while (out.some((taken) => taken.toLowerCase() === name.toLowerCase())) {
      name = `${base} ${n}`;
      n += 1;
    }
    out.push(name);
  });
  return out;
}

/** Everything that would make a setup unplayable. Empty means ready to deal. */
export function setupProblems(setup: PartySetup): string[] {
  const problems: string[] = [];
  const count = setup.names.length;
  if (count < MIN_PLAYERS || count > MAX_PLAYERS) problems.push(`Play with ${MIN_PLAYERS} to ${MAX_PLAYERS} people.`);
  if (setup.imposters !== 1 && setup.imposters !== 2) problems.push('Choose one or two imposters.');
  else if (setup.imposters > maxImposters(count)) problems.push(`Two imposters need at least ${TWO_IMPOSTERS_FROM} players.`);
  return problems;
}

function pick(max: number, random: () => number): number {
  return Math.min(max - 1, Math.floor(random() * max));
}

/**
 * Choose the word, the imposters and who starts. `used` holds words already
 * played this sitting; they are avoided until the group has been through them all.
 */
export function deal(setup: PartySetup, words: readonly PartyWord[], used: ReadonlySet<string>, random: () => number = Math.random): Deal {
  const problems = setupProblems(setup);
  if (problems.length > 0) throw new Error(problems.join(' '));
  const inGroup = words.filter((entry) => setup.group === 'any' || entry.group === setup.group);
  if (inGroup.length === 0) throw new Error('There are no words in that category.');
  const fresh = inGroup.filter((entry) => !used.has(entry.word));
  const choices = fresh.length > 0 ? fresh : inGroup;
  const word = choices[pick(choices.length, random)] as PartyWord;

  const count = setup.names.length;
  const imposter = Array<boolean>(count).fill(false);
  let placed = 0;
  while (placed < setup.imposters) {
    const seat = pick(count, random);
    if (!imposter[seat]) {
      imposter[seat] = true;
      placed += 1;
    }
  }
  return { word, imposter, starter: pick(count, random) };
}

/** What one player's card says. */
export function cardFor(dealt: Deal, seat: number): { imposter: boolean; text: string } {
  return dealt.imposter[seat] ? { imposter: true, text: dealt.word.hint } : { imposter: false, text: dealt.word.word };
}

/** After the vote: the group wins only if everyone it picked is an imposter and none got away. */
export function groupWins(dealt: Deal, accused: readonly number[]): boolean {
  const imposters = dealt.imposter.map((is, seat) => (is ? seat : -1)).filter((seat) => seat >= 0);
  return accused.length === imposters.length && imposters.every((seat) => accused.includes(seat));
}
