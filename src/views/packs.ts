import { h, srOnly } from '../dom';
import { packProgress } from '../modes/packs';
import { PACKS_SEARCH, packSearch } from '../router';
import { PACKS, PACK_SETS, PACK_SET_SIZE, packForDay, type Pack } from '../shared/packs';
import { icon, mark } from '../sprites';
import { backTo, homeLink, topBar } from './common';

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

/** One pip per set: filled when played, starred when perfect. Decorative; the words beside it say the same. */
function setPips(best: ReadonlyArray<number | null>): HTMLElement {
  return h(
    'span',
    { class: 'setpips', 'aria-hidden': 'true' },
    ...best.map((score) => h('span', { class: `setpips__pip${score === null ? '' : score === PACK_SET_SIZE ? ' is-perfect' : ' is-on'}` })),
  );
}

function progressLine(played: number, perfect: number): string {
  if (played === 0) return `${PACK_SETS} sets of ${PACK_SET_SIZE}`;
  if (perfect === PACK_SETS) return 'Every set perfect';
  if (played === PACK_SETS) return `Complete · ${perfect} perfect`;
  return `${played} of ${PACK_SETS} sets played`;
}

/** Every pack, with how far along each one is. */
export function packsView(options: { today: string; poolId: string }): HTMLElement {
  const todays = packForDay(options.today);
  return h(
    'section',
    { class: 'packs-page', 'data-view': 'packs' },
    topBar(homeLink('Lineup', 'back'), 'Packs'),
    h(
      'header',
      { class: 'masthead masthead--mode' },
      h('div', { class: 'prize' }, icon('box', { scale: 4 })),
      h('h1', { class: 'wordmark wordmark--day', tabindex: -1, 'data-focus': true }, 'Packs'),
      h('p', { class: 'masthead__lede' }, `Themed sets of ${PACK_SET_SIZE} questions. Play them whenever you like, in any order. Each pack also has its own day of the week, when five of its questions are the day’s special.`),
    ),
    h(
      'ol',
      { class: 'packs' },
      ...PACKS.map((pack) => {
        const progress = packProgress(options.poolId, pack);
        const search = packSearch(pack.id);
        return h(
          'li',
          {},
          h(
            'a',
            { class: `packcard${progress.played === PACK_SETS ? ' is-done' : ''}`, href: search, 'data-nav': search, 'data-surface': pack.surface, 'data-pack': pack.id, 'data-played': progress.played },
            h('span', { class: 'packcard__name' }, pack.name),
            h('span', { class: 'packcard__blurb' }, pack.blurb),
            h('span', { class: 'packcard__foot' }, setPips(progress.best), h('span', { class: 'packcard__status' }, progressLine(progress.played, progress.perfect))),
            h('span', { class: `packcard__day${pack === todays ? ' is-today' : ''}` }, pack === todays ? 'Today’s theme' : WEEKDAYS[pack.weekday]),
          ),
        );
      }),
    ),
  );
}

/** One pack: its sets, and how each went. */
export function packView(options: { pack: Pack; poolId: string }): HTMLElement {
  const { pack } = options;
  const progress = packProgress(options.poolId, pack);
  return h(
    'section',
    { class: 'pack-page', 'data-mode': 'pack', 'data-pack': pack.id, 'data-played': progress.played },
    topBar(backTo('Packs', PACKS_SEARCH), pack.name),
    h(
      'article',
      { class: 'sheet sheet--pack', 'data-surface': pack.surface },
      h('p', { class: 'sheet__context' }, 'Pack'),
      h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, pack.name),
      h('p', { class: 'sheet__lede' }, `${pack.blurb}. ${progressLine(progress.played, progress.perfect)}.`),
      h(
        'ol',
        { class: 'sets' },
        ...progress.best.map((score, set) => {
          const search = packSearch(pack.id, set + 1);
          return h(
            'li',
            {},
            h(
              'a',
              { class: `setrow${score === null ? '' : ' is-played'}`, href: search, 'data-nav': search, 'data-set': set + 1, 'data-best': score ?? '' },
              h('span', { class: 'setrow__name' }, `Set ${set + 1}`),
              score === null
                ? h('span', { class: 'setrow__status' }, 'Play')
                : h('span', { class: 'setrow__status' }, score === PACK_SET_SIZE ? icon('star', { scale: 2 }) : mark('check', 2), `Best: ${score} of ${PACK_SET_SIZE}`, srOnly('. Play again')),
            ),
          );
        }),
      ),
      h('p', { class: 'note' }, `On ${WEEKDAYS[pack.weekday]}, five ${pack.name} questions are the day’s special.`),
    ),
  );
}
