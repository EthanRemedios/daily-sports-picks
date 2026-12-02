import { h } from '../dom';
import { DAILY_MODES, type DailyModeId } from '../router';
import { formatNumber } from '../shared/format';
import { packForDay } from '../shared/packs';
import { store } from '../store';
import { modeCard } from './common';

/** What a finished or half-played daily game says on its card. Null when it has not been opened. */
export function dailyStatus(day: string, mode: DailyModeId): { text: string; done: boolean } | null {
  const finish = store.finished(day, mode);
  if (!finish) return store.state(day, mode) === null ? null : { text: 'Continue', done: false };
  const { score, max } = finish;
  switch (mode) {
    case 'cuts':
      return { text: `${score} points`, done: true };
    case 'squads':
      return { text: score >= max ? 'Solved' : `${score} of ${max} groups`, done: true };
    case 'rank':
      return { text: `${score} of ${max}`, done: true };
    case 'bust':
      return { text: score > 0 ? `${formatNumber(score)} of ${formatNumber(max)}` : 'Bust', done: true };
    case 'nameplate':
      return { text: score > 0 ? `Solved in ${max + 1 - score}` : 'Not solved', done: true };
  }
}

export function dailyCard(mode: DailyModeId, day: string, today: string): HTMLAnchorElement {
  const status = dailyStatus(day, mode);
  return modeCard(mode, { day: day === today ? null : day, status: status?.text ?? null, done: status?.done ?? false });
}

/** The day's themed special, as a card: the pack's name, and how it went. */
export function specialCard(day: string, today: string): HTMLAnchorElement {
  const pack = packForDay(day);
  const finish = store.finished(day, 'special');
  const status = finish ? `${finish.score} of ${finish.max}` : store.state(day, 'special') === null ? null : 'Continue';
  // The theme is the headline; what it covers is underneath until there is a result to show.
  return modeCard('special', { day: day === today ? null : day, name: pack.name, copy: `${day === today ? 'Today’s special' : 'Special of the day'}: ${pack.blurb}`, status: status === null ? null : `${day === today ? 'Today’s special' : 'Special of the day'}: ${status}`, done: finish !== null });
}

/** The five daily games as a shelf of cards, optionally leaving out the one on screen. */
export function dailyShelf(day: string, today: string, except: DailyModeId | null = null, heading = 'More daily games'): HTMLElement {
  return h(
    'div',
    { class: 'shelf-block' },
    h('h2', { class: 'subhead' }, heading),
    h('nav', { class: 'modes', 'aria-label': heading }, ...DAILY_MODES.filter((mode) => mode !== except).map((mode) => dailyCard(mode, day, today))),
  );
}
