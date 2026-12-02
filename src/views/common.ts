import { surfaceArt } from '../art';
import type { News } from '../celebrate';
import { h, srOnly } from '../dom';
import { MODE_NAME, ARCHIVE_SEARCH, HOME_SEARCH, RECORDS_SEARCH, daySearch, modeSearch, roundSearch, type ModeId } from '../router';
import { QUESTIONS_PER_ROUND, ROUND_NAME, type RoundId } from '../shared/catalog';
import { formatDayShort } from '../shared/dates';
import type { SourceRef } from '../shared/types';
import { canShareNatively, shareText } from '../share';
import { flicker, icon, mark, type SpriteName } from '../sprites';
import { getAttempt, isFinished, results, roundRecord, type RoundSaved } from '../state';
import { store } from '../store';
import type { Tier } from '../modes/tiers';
import { TIERS } from '../modes/tiers';

/** What a screen may ask the app to do. */
export interface App {
  /** Go to another place in the site. */
  go(search: string): void;
  /** Draw the current place again. */
  refresh(): void;
  /** The current time in milliseconds. */
  now(): number;
  /** Full address of the page, for building challenge links. */
  pageUrl(): string;
}

const TILE_COPY = `Play ${QUESTIONS_PER_ROUND} questions`;

/** For screen readers, where the short visible label is not enough. */
const TILE_SPOKEN: Record<RoundId, string> = {
  nhl: 'hockey',
  nba: 'basketball',
  nfl: 'football',
  mixed: 'all three leagues',
};

/** Result marks carry a drawn symbol as well as a fill, so they never rely on color. */
export function squares(hits: readonly boolean[], total: number, label: string): HTMLElement {
  const items = Array.from({ length: total }, (_, i) => {
    const hit = hits[i];
    const state = hit === undefined ? 'todo' : hit ? 'hit' : 'miss';
    const text = hit === undefined ? 'not answered' : hit ? 'correct' : 'missed';
    return h('li', { class: `square square--${state}` }, hit === undefined ? null : mark(hit ? 'check' : 'cross', 1), srOnly(`Question ${i + 1}: ${text}`));
  });
  return h('ol', { class: 'squares', 'aria-label': label }, ...items);
}

/** One of the four big play buttons. It is a real link, so it also works as a shareable address. */
export function roundTile(day: string, round: RoundId, options: { small?: boolean; shortcut?: number } = {}): HTMLAnchorElement {
  // What is on screen comes from the attempt in memory, or from what was saved on an earlier visit.
  const attempt = getAttempt(day, round);
  const saved = attempt ? null : store.state<RoundSaved>(day, roundRecord(round));
  const hits = attempt ? results(attempt) : (saved?.hits ?? []);
  const answered = attempt ? attempt.answers.length : hits.length;
  const done = attempt ? isFinished(attempt) : hits.length >= QUESTIONS_PER_ROUND;
  const right = hits.filter(Boolean).length;
  let status: HTMLElement;
  if (done) {
    status = h(
      'span',
      { class: 'tile__sub tile__sub--done' },
      options.small ? `${right} of ${QUESTIONS_PER_ROUND}` : `You got ${right} of ${QUESTIONS_PER_ROUND}`,
      // The small tiles under a result have no room for five squares; the score says it.
      options.small ? null : squares(hits, QUESTIONS_PER_ROUND, 'Your answers'),
    );
  } else if (answered > 0 || attempt?.revealed) {
    const at = Math.min((attempt ? attempt.index : answered) + 1, QUESTIONS_PER_ROUND);
    status = h('span', { class: 'tile__sub' }, options.small ? 'Continue' : `Continue at question ${at}`);
  } else {
    status = h('span', { class: 'tile__sub' }, options.small ? 'Play' : TILE_COPY, options.small ? null : srOnly(`, ${TILE_SPOKEN[round]}`));
  }
  return h(
    'a',
    {
      class: options.small ? 'tile tile--small' : 'tile',
      href: roundSearch(day, round),
      'data-nav': roundSearch(day, round),
      'data-surface': round,
      'data-round': round,
      ...(options.shortcut ? { 'data-shortcut': options.shortcut } : {}),
    },
    surfaceArt(round),
    h('span', { class: 'tile__name' }, ROUND_NAME[round]),
    status,
  );
}

const MODE_COPY: Record<ModeId, string> = {
  streak: 'Go until you miss',
  blitz: 'Beat the clock',
  mystery: 'Ask, then name him',
  imposter: 'Pass-and-play bluffing',
  closest: 'Pass-and-play number duel',
  cuts: 'Name a top-ten finisher',
  squads: 'Find four groups of four',
  rank: 'Order five seasons, sight unseen',
  bust: 'Blackjack with season totals',
  nameplate: 'Spell the surname',
  special: 'Five themed questions',
  pack: 'Themed question packs',
};

const MODE_ICON: Record<Exclude<ModeId, 'streak'>, SpriteName> = {
  blitz: 'clock',
  mystery: 'mystery',
  imposter: 'mask',
  closest: 'target',
  cuts: 'board',
  squads: 'grid',
  rank: 'podium',
  bust: 'card',
  nameplate: 'jersey',
  special: 'star',
  pack: 'box',
};

function modeSprite(mode: ModeId): Element {
  if (mode === 'streak') return flicker(3);
  return icon(MODE_ICON[mode], { scale: 3 });
}

export interface ModeCardOptions {
  /** A dated link, for a day other than today. */
  day?: string | null;
  /** Shown in place of the description: a result, or "Continue". */
  status?: string | null;
  /** True when the status is a finished result. */
  done?: boolean;
  /** Replaces the name on the card. */
  name?: string;
  /** Replaces the description. */
  copy?: string;
  /** Replaces the link. */
  search?: string;
}

/** A card on one of the shelves under the four rounds. */
export function modeCard(mode: ModeId, options: ModeCardOptions = {}): HTMLAnchorElement {
  const search = options.search ?? modeSearch(mode, options.day);
  return h(
    'a',
    { class: `mode${options.done ? ' is-done' : ''}`, href: search, 'data-nav': search, 'data-mode': mode },
    h('span', { class: 'mode__art' }, modeSprite(mode)),
    h('span', { class: 'mode__name' }, options.name ?? MODE_NAME[mode]),
    h('span', { class: `mode__sub${options.status ? ' mode__sub--status' : ''}` }, options.status ?? options.copy ?? MODE_COPY[mode]),
  );
}

/** A line only people with a keyboard see (hidden on touch screens by the stylesheet). */
export function keyboardHint(text: string): HTMLElement {
  return h('p', { class: 'keys' }, text);
}

function backLink(text: string, href: string, search: string, home: boolean): HTMLAnchorElement {
  return h('a', { class: 'back', href, 'data-nav': search, ...(home ? { 'data-home': true } : {}) }, mark('back', 2), h('span', {}, text));
}

/** A back link to any place in the site. */
export function backTo(text: string, search: string): HTMLAnchorElement {
  return backLink(text, search, search, false);
}

export function homeLink(text: string, className = 'link'): HTMLAnchorElement {
  // "./" is the page itself without a query, wherever the site is hosted.
  if (className === 'back') return backLink(text, './', HOME_SEARCH, true);
  return h('a', { class: className, href: './', 'data-nav': HOME_SEARCH, 'data-home': true }, text);
}

/** Back to the lineup a round belongs to: home for today, the day page for an earlier day. */
export function lineupLink(day: string, today: string, text: string, className = 'link'): HTMLAnchorElement {
  if (day === today) return homeLink(text, className);
  if (className === 'back') return backLink(text, daySearch(day), daySearch(day), false);
  return h('a', { class: className, href: daySearch(day), 'data-nav': daySearch(day) }, text);
}

export function recordsLink(text: string, className = 'link'): HTMLAnchorElement {
  return h('a', { class: className, href: RECORDS_SEARCH, 'data-nav': RECORDS_SEARCH }, text);
}

export function archiveLink(text: string): HTMLAnchorElement {
  return h('a', { class: 'link', href: ARCHIVE_SEARCH, 'data-nav': ARCHIVE_SEARCH }, text);
}

/** The strip at the top of every game screen: a way back, and where you are. */
export function topBar(back: HTMLAnchorElement, where: string): HTMLElement {
  return h('header', { class: 'bar' }, back, h('p', { class: 'bar__where' }, where));
}

/** "Source: nflverse, CC BY 4.0", linking to the dataset. Opens only when tapped. */
export function sourceLine(source: SourceRef | undefined, className = 'reveal__source'): HTMLElement | null {
  if (!source) return null;
  return h(
    'p',
    { class: className },
    'Source: ',
    h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.name, srOnly(' (opens in a new tab)')),
    `, ${source.license}`,
  );
}

/** A title on the career ladder, with one star per rung. */
export function tierBadge(tier: Tier): HTMLElement {
  const rung = TIERS.indexOf(tier);
  return h(
    'p',
    { class: 'tier', 'data-tier': tier },
    h('span', { class: 'tier__stars', 'aria-hidden': 'true' }, ...Array.from({ length: rung }, () => icon('star', { scale: 2 }))),
    h('span', { class: 'tier__name' }, tier),
  );
}

/** The fuss a result screen makes when there is news: the streak kept alive, a best beaten. */
export function newsBanner(news: News | null, options: { best?: boolean; bestText?: string } = {}): HTMLElement | null {
  if (!news) return null;
  const best = news.best && options.best !== false;
  if (news.streak === null && !best) return null;
  return h(
    'div',
    { class: 'news' },
    news.streak !== null
      ? h('p', { class: 'news__item news__item--streak', 'data-news': 'streak' }, flicker(2), h('span', {}, news.streak === 1 ? 'Streak started: day 1' : `${news.streak}-day streak`))
      : null,
    best ? h('p', { class: 'news__item news__item--best', 'data-news': 'best' }, icon('medal', { scale: 2 }), h('span', {}, options.bestText ?? 'New personal best')) : null,
  );
}

/**
 * Share and copy buttons with every fallback: the native share sheet where
 * there is one, the clipboard otherwise, and the text itself to copy by hand
 * when neither is allowed.
 */
export function shareBox(text: string): HTMLElement {
  const status = h('p', { class: 'share__status', role: 'status', 'aria-live': 'polite' });
  const manualText = h('textarea', { class: 'share__text', readonly: true, rows: 4, 'aria-label': 'Your result, ready to copy' }, text);
  const manual = h(
    'div',
    { class: 'share__manual', hidden: true },
    h('p', { class: 'note' }, 'Copying is blocked in this browser. Select the text and copy it yourself.'),
    manualText,
  );

  async function run(preferNative: boolean): Promise<void> {
    const outcome = await shareText(text, preferNative);
    if (outcome === 'copied') status.textContent = 'Copied. Paste it into your group chat.';
    else if (outcome === 'shared') status.textContent = 'Shared.';
    else if (outcome === 'cancelled') status.textContent = '';
    else {
      // Last resort, for browsers without the clipboard API (plain http, old WebViews):
      // show the text selected, and try the legacy copy command on it.
      manual.hidden = false;
      manualText.focus();
      manualText.select();
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      if (copied) {
        manual.hidden = true;
        status.textContent = 'Copied. Paste it into your group chat.';
      } else {
        status.textContent = '';
      }
    }
  }

  const native = canShareNatively();
  return h(
    'div',
    { class: 'share' },
    h(
      'div',
      { class: 'share__buttons' },
      native
        ? h('button', { class: 'button button--primary', type: 'button', 'data-share': 'native', onclick: () => void run(true) }, 'Share result')
        : null,
      h(
        'button',
        { class: native ? 'button button--quiet' : 'button button--primary', type: 'button', 'data-share': 'copy', onclick: () => void run(false) },
        'Copy result',
      ),
    ),
    status,
    manual,
  );
}

/** Days that can be played right now: published and not in the future. Newest first. */
export function playableDays(published: readonly string[], today: string): string[] {
  return published.filter((day) => day <= today).reverse();
}

export function dayList(days: readonly string[], today: string): HTMLElement {
  if (days.length === 0) {
    return h('p', { class: 'note' }, 'No lineups are open yet.');
  }
  return h(
    'ol',
    { class: 'days' },
    ...days.map((day) =>
      h(
        'li',
        {},
        h(
          'a',
          { class: 'days__link', href: daySearch(day), 'data-nav': daySearch(day) },
          h('span', { class: 'days__date' }, formatDayShort(day)),
          h('span', { class: 'days__tag' }, day === today ? 'Today' : 'Play'),
        ),
      ),
    ),
  );
}

export interface NoticeOptions {
  title: string;
  body: Array<string | Node>;
  /** Shown under the message, usually the archive. */
  published?: readonly string[];
  today: string;
  /** Replaces the default "Go to today's lineup" button. Pass null for no button. */
  action?: HTMLElement | null;
}

/** A plain message with a way forward. Used for bad links, days outside coverage and load failures. */
export function noticeView(options: NoticeOptions): HTMLElement {
  const days = options.published ? playableDays(options.published, options.today) : [];
  return h(
    'section',
    { class: 'notice' },
    h('h1', { class: 'notice__title', tabindex: -1, 'data-focus': true }, options.title),
    ...options.body.map((part) => (typeof part === 'string' ? h('p', { class: 'notice__body' }, part) : part)),
    options.action === undefined ? h('p', {}, homeLink('Go to today’s lineup', 'button button--primary')) : options.action,
    options.published ? h('h2', { class: 'notice__sub' }, 'Lineups you can play now') : null,
    options.published ? dayList(days, options.today) : null,
  );
}
