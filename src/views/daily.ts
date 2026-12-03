import { h } from '../dom';
import { DAILY_MODES, type DailyModeId } from '../router';
import { formatNumber } from '../shared/format';
import { DEFAULT_PICK, parsePickKey, pickTag, pickedId, type Pick } from '../shared/picks';
import { store } from '../store';
import { modeCard } from './common';

/** The pick a daily game opens with on this device: the last one used, or all leagues and every season. */
export function lastPick(mode: DailyModeId): Pick {
  const key = store.pickFor(mode);
  return (key ? parsePickKey(key) : null) ?? DEFAULT_PICK;
}

/** What a finished or half-played daily game says on its card, for the pick it will open with. Null when that pick has not been opened. */
export function dailyStatus(day: string, mode: DailyModeId, pick: Pick = lastPick(mode)): { text: string; done: boolean } | null {
  const id = pickedId(mode, pick);
  const finish = store.finished(day, id);
  if (!finish) return store.state(day, id) === null ? null : { text: 'Continue', done: false };
  const { score, max } = finish;
  switch (mode) {
    case 'statline':
      return { text: score > 0 ? `Solved in ${max + 1 - score}` : 'Not solved', done: true };
    case 'rare':
      return { text: `${formatNumber(score)} points`, done: true };
    case 'nameplate':
      return { text: score > 0 ? `Solved in ${max + 1 - score}` : 'Not solved', done: true };
  }
}

export function dailyCard(mode: DailyModeId, day: string, today: string): HTMLAnchorElement {
  const pick = lastPick(mode);
  const status = dailyStatus(day, mode, pick);
  const tag = pickTag(pick);
  // The card says which pick it opens with, so the result under it is never mistaken for another pick's.
  const text = status ? (tag ? `${tag}: ${status.text}` : status.text) : tag || null;
  return modeCard(mode, { day: day === today ? null : day, status: text, done: status?.done ?? false });
}

/** The daily games as a shelf of cards, optionally leaving out the one on screen. */
export function dailyShelf(day: string, today: string, except: DailyModeId | null = null, heading = 'More daily games'): HTMLElement {
  return h(
    'div',
    { class: 'shelf-block' },
    h('h2', { class: 'subhead' }, heading),
    h('nav', { class: 'modes', 'aria-label': heading }, ...DAILY_MODES.filter((mode) => mode !== except).map((mode) => dailyCard(mode, day, today))),
  );
}
