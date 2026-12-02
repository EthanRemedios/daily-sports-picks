import { ROUND_NAME, type RoundId } from './shared/catalog';
import { formatDayShort } from './shared/dates';

export const SITE_NAME = 'Daily Sports Picks';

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

/**
 * The text people paste into a group chat. It names the league and date, shows
 * one square per question without giving any answer away, and ends with the
 * link that opens the same three questions.
 */
export function buildShareText(input: ShareInput): string {
  const score = input.results.filter(Boolean).length;
  const squares = input.results.map((hit) => (hit ? HIT : MISS)).join('');
  return [
    `${SITE_NAME}: ${ROUND_NAME[input.round]}`,
    formatDayShort(input.day),
    `${squares} ${score}/${input.results.length}`,
    input.url,
  ].join('\n');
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
