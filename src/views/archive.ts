import { h } from '../dom';
import { formatDayShort } from '../shared/dates';
import { dayList, homeLink, playableDays } from './common';

export function archiveView(published: readonly string[], today: string): HTMLElement {
  const days = playableDays(published, today);
  const last = published.at(-1);
  return h(
    'section',
    { class: 'archive' },
    h(
      'header',
      { class: 'masthead' },
      h('p', { class: 'masthead__back' }, homeLink('Today’s lineup', 'back')),
      h('h1', { class: 'wordmark wordmark--day', tabindex: -1, 'data-focus': true }, 'Earlier lineups'),
      h('p', { class: 'masthead__lede' }, 'Every published day stays open. Links to old rounds keep working.'),
    ),
    dayList(days, today),
    last && last >= today ? h('p', { class: 'note' }, `Lineups are published through ${formatDayShort(last)}.`) : null,
  );
}
