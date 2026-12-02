import { h } from '../dom';
import { HOLD_MS, MAX_PLAYERS, MIN_PLAYERS, NAME_LIMIT, TWO_IMPOSTERS_FROM, WORD_GROUPS, cardFor, cleanNames, deal, groupWins, maxImposters, setupProblems, type Deal, type PartySetup } from '../modes/imposter';
import type { PartySet } from '../shared/extras';
import { icon, mark } from '../sprites';
import { homeLink, topBar } from '../views/common';
import { showName } from '../views/round';
import type { Screen, Stage } from './types';

type Phase = 'setup' | 'pass' | 'talk' | 'reveal';

interface Party {
  phase: Phase;
  /** What is typed in the name boxes. Tidied when the words are dealt. */
  typed: string[];
  setup: PartySetup;
  dealt: Deal | null;
  seen: boolean[];
  accused: number[];
  /** Words already played this sitting. */
  used: Set<string>;
  rounds: number;
}

/** One table of players per tab. Nothing about it is stored. */
const party: Party = {
  phase: 'setup',
  typed: ['', '', '', ''],
  setup: { names: [], imposters: 1, group: 'any' },
  dealt: null,
  seen: [],
  accused: [],
  used: new Set(),
  rounds: 0,
};

/**
 * Imposter: a pass-the-phone party game. Everyone holds their own name to see
 * a card: the secret word, or, for an imposter, only a hint.
 */
export function openImposter(stage: Stage, words: PartySet, focus: boolean): Screen {
  /** Hides whatever card is showing. Set while the pass screen is up. */
  let coverCards: () => void = () => undefined;

  function players(): number {
    return party.typed.length;
  }

  function setPlayers(count: number): void {
    const next = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, count));
    while (party.typed.length < next) party.typed.push('');
    party.typed.length = next;
    if (party.setup.imposters > maxImposters(next)) party.setup.imposters = 1;
    draw(false);
    stage.root.querySelector<HTMLElement>('[data-count]')?.focus({ preventScroll: true });
    stage.announce(`${next} players.`);
  }

  function dealWords(): void {
    const setup: PartySetup = { ...party.setup, names: cleanNames(party.typed) };
    if (setupProblems(setup).length > 0) return;
    party.setup = setup;
    party.dealt = deal(setup, words.words, party.used);
    party.used.add(party.dealt.word.word);
    party.seen = setup.names.map(() => false);
    party.accused = [];
    party.rounds += 1;
    party.phase = 'pass';
    draw(true);
    window.scrollTo(0, 0);
  }

  function setupView(): HTMLElement {
    const count = players();
    const twoAllowed = maxImposters(count) >= 2;
    return h(
      'section',
      { class: 'party party--setup', 'data-mode': 'imposter', 'data-phase': 'setup' },
      topBar(homeLink('Lineup', 'back'), 'Imposter'),
      h(
        'article',
        { class: 'sheet sheet--party', 'data-surface': 'mixed' },
        h('div', { class: 'prize' }, icon('mask', { scale: 4 })),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, 'Imposter'),
        h('p', { class: 'sheet__lede' }, 'Everyone gets the same secret word, except the imposter, who only gets a hint. Pass the phone, take turns giving one clue word, then vote on who is bluffing.'),

        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label', id: 'party-count' }, 'Players'),
          h(
            'div',
            { class: 'stepper', role: 'group', 'aria-labelledby': 'party-count' },
            h('button', { class: 'stepper__button', type: 'button', 'data-less': true, 'aria-label': 'One player fewer', ...(count <= MIN_PLAYERS ? { disabled: true } : {}), onclick: () => setPlayers(count - 1) }, '−'),
            h('output', { class: 'stepper__value', 'data-count': true, tabindex: -1, 'aria-live': 'off' }, String(count)),
            h('button', { class: 'stepper__button', type: 'button', 'data-more': true, 'aria-label': 'One player more', ...(count >= MAX_PLAYERS ? { disabled: true } : {}), onclick: () => setPlayers(count + 1) }, '+'),
          ),
        ),

        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label' }, 'Names'),
          h(
            'div',
            { class: 'names' },
            ...party.typed.map((value, i) => {
              const input = h('input', {
                class: 'names__input',
                type: 'text',
                'data-name': i,
                maxlength: NAME_LIMIT,
                autocomplete: 'off',
                autocapitalize: 'words',
                spellcheck: 'false',
                placeholder: `Player ${i + 1}`,
                'aria-label': `Name of player ${i + 1}`,
              });
              input.value = value;
              input.addEventListener('input', () => {
                party.typed[i] = input.value;
              });
              return input;
            }),
          ),
        ),

        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label', id: 'party-imposters' }, 'Imposters'),
          h(
            'div',
            { class: 'picker', role: 'group', 'aria-labelledby': 'party-imposters' },
            ...[1, 2].map((value) =>
              h(
                'button',
                {
                  class: 'chip',
                  type: 'button',
                  'data-imposters': value,
                  'aria-pressed': String(party.setup.imposters === value),
                  ...(value === 2 && !twoAllowed ? { disabled: true } : {}),
                  onclick: () => {
                    party.setup.imposters = value;
                    draw(false);
                    stage.root.querySelector<HTMLElement>(`[data-imposters="${value}"]`)?.focus({ preventScroll: true });
                  },
                },
                value === 1 ? 'One' : 'Two',
              ),
            ),
          ),
          twoAllowed ? null : h('p', { class: 'note' }, `Two imposters need at least ${TWO_IMPOSTERS_FROM} players.`),
        ),

        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label', id: 'party-words' }, 'Secret words'),
          h(
            'div',
            { class: 'picker picker--wrap', role: 'group', 'aria-labelledby': 'party-words' },
            ...WORD_GROUPS.map((group) =>
              h(
                'button',
                {
                  class: 'chip',
                  type: 'button',
                  'data-group': group.id,
                  'aria-pressed': String(party.setup.group === group.id),
                  onclick: () => {
                    party.setup.group = group.id;
                    draw(false);
                    stage.root.querySelector<HTMLElement>(`[data-group="${group.id}"]`)?.focus({ preventScroll: true });
                  },
                },
                group.name,
              ),
            ),
          ),
        ),

        h('button', { class: 'button button--primary', type: 'button', 'data-deal': true, onclick: dealWords }, 'Deal the cards'),
      ),
    );
  }

  function passView(): HTMLElement {
    const dealt = party.dealt as Deal;
    const names = party.setup.names;
    const role = h('p', { class: 'card__role' }, 'Cards are face down');
    const text = h('p', { class: 'card__text' });
    const back = h('div', { class: 'card__back', 'aria-hidden': 'true' }, icon('lock', { scale: 4 }));
    const card = h('div', { class: 'card', 'data-card': true, 'data-open': 'false' }, back, role, text);
    const ready = h('button', { class: 'button button--primary', type: 'button', 'data-ready': true, onclick: () => go('talk') }, 'Everyone has seen their card');
    let openSeat = -1;
    const timers = new Map<number, number>();

    const refreshReady = (): void => {
      const all = party.seen.every(Boolean);
      ready.disabled = !all;
      ready.textContent = all ? 'Everyone has seen their card' : `${party.seen.filter(Boolean).length} of ${names.length} have looked`;
    };

    const cover = (): void => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
      for (const seat of stage.root.querySelectorAll('.seat.is-arming, .seat.is-held')) seat.classList.remove('is-arming', 'is-held');
      if (openSeat === -1) return;
      const seat = openSeat;
      openSeat = -1;
      // Take the secret out of the page entirely, not just out of sight.
      text.textContent = '';
      role.textContent = 'Cards are face down';
      card.dataset.open = 'false';
      card.classList.remove('card--imposter');
      party.seen[seat] = true;
      const button = stage.root.querySelector<HTMLElement>(`.seat[data-seat="${seat}"]`);
      if (button) {
        button.dataset.seen = 'true';
        button.querySelector('.seat__state')?.replaceChildren(...seenLabel());
      }
      refreshReady();
    };
    coverCards = cover;

    const turnOver = (seat: number): void => {
      const mine = cardFor(dealt, seat);
      openSeat = seat;
      role.textContent = mine.imposter ? `${names[seat]}, you are the imposter. Your hint:` : `${names[seat]}, the secret word is:`;
      text.textContent = showName(mine.text);
      card.dataset.open = 'true';
      card.classList.toggle('card--imposter', mine.imposter);
      stage.root.querySelector(`.seat[data-seat="${seat}"]`)?.classList.replace('is-arming', 'is-held');
    };

    const seenLabel = (): Array<Node | string> => [mark('check', 2), 'Seen'];

    const seats = names.map((name, seat) => {
      const button = h(
        'button',
        { class: 'seat', type: 'button', 'data-seat': seat, 'data-seen': String(party.seen[seat]) },
        h('span', { class: 'seat__name' }, name),
        h('span', { class: 'seat__state' }, ...(party.seen[seat] ? seenLabel() : ['Hold to look'])),
      );
      const press = (): void => {
        if (timers.has(seat) || openSeat !== -1) return;
        button.classList.add('is-arming');
        timers.set(seat, window.setTimeout(() => {
          timers.delete(seat);
          turnOver(seat);
        }, HOLD_MS));
      };
      button.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        try {
          button.setPointerCapture(event.pointerId);
        } catch {
          // Not every browser can capture every pointer; releasing still works without it.
        }
        press();
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(type, cover);
      button.addEventListener('keydown', (event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault();
          press();
        }
      });
      button.addEventListener('keyup', (event) => {
        if (event.key === ' ' || event.key === 'Enter') cover();
      });
      button.addEventListener('blur', cover);
      // A long press must not open a menu or select text over somebody's secret.
      button.addEventListener('contextmenu', (event) => event.preventDefault());
      return h('li', {}, button);
    });

    refreshReady();
    return h(
      'section',
      { class: 'party party--pass', 'data-mode': 'imposter', 'data-phase': 'pass' },
      topBar(homeLink('Lineup', 'back'), `Imposter, round ${party.rounds}`),
      h('h1', { class: 'party__title', tabindex: -1, 'data-focus': true }, 'Pass the phone'),
      h('p', { class: 'party__lede' }, 'Hold your own name to turn your card over, and let go to hide it. Keep the screen to yourself.'),
      card,
      h('ul', { class: 'seats' }, ...seats),
      h('div', { class: 'actions actions--still' }, ready),
    );
  }

  function talkView(): HTMLElement {
    const dealt = party.dealt as Deal;
    const names = party.setup.names;
    const needed = party.setup.imposters;
    const reveal = h('button', { class: 'button button--primary', type: 'button', 'data-reveal': true, onclick: () => go('reveal') }, 'Reveal');
    const refresh = (): void => {
      reveal.disabled = party.accused.length !== needed;
      reveal.textContent = party.accused.length === needed ? 'Reveal' : needed === 1 ? 'Pick one name to vote out' : `Pick ${needed} names to vote out`;
    };
    refresh();
    return h(
      'section',
      { class: 'party party--talk', 'data-mode': 'imposter', 'data-phase': 'talk' },
      topBar(homeLink('Lineup', 'back'), `Imposter, round ${party.rounds}`),
      h('h1', { class: 'party__title', tabindex: -1, 'data-focus': true }, 'Find the imposter'),
      h(
        'ol',
        { class: 'steps' },
        h('li', {}, h('strong', { 'data-starter': true }, names[dealt.starter]), ' goes first. Take turns saying one word about the secret word.'),
        h('li', {}, 'Go around twice. Imposters: bluff. Everyone else: prove you know it without giving it away.'),
        h('li', {}, needed === 1 ? 'Then vote out loud and tap the name the table picks.' : 'Then vote out loud and tap the two names the table picks.'),
      ),
      h(
        'ul',
        { class: 'seats seats--vote' },
        ...names.map((name, seat) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                class: 'seat seat--vote',
                type: 'button',
                'data-vote': seat,
                'aria-pressed': String(party.accused.includes(seat)),
                onclick: (event: Event) => {
                  const at = party.accused.indexOf(seat);
                  if (at !== -1) party.accused.splice(at, 1);
                  else {
                    party.accused.push(seat);
                    // Choosing one more than needed drops the earliest choice.
                    if (party.accused.length > needed) party.accused.shift();
                  }
                  for (const button of stage.root.querySelectorAll<HTMLElement>('[data-vote]')) {
                    button.setAttribute('aria-pressed', String(party.accused.includes(Number(button.dataset.vote))));
                  }
                  refresh();
                  (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
                },
              },
              h('span', { class: 'seat__name' }, name),
              h('span', { class: 'seat__state' }, 'Vote out'),
            ),
          ),
        ),
      ),
      h('div', { class: 'actions actions--still' }, reveal, h('button', { class: 'button button--quiet', type: 'button', 'data-skip': true, onclick: () => {
        party.accused = [];
        go('reveal');
      } }, 'Skip the vote')),
    );
  }

  function revealView(): HTMLElement {
    const dealt = party.dealt as Deal;
    const names = party.setup.names;
    const imposters = dealt.imposter.filter(Boolean).length;
    const voted = party.accused.length > 0;
    const won = voted && groupWins(dealt, party.accused);
    const caught = party.accused.filter((seat) => dealt.imposter[seat]).length;
    const outcome = !voted ? 'none' : won ? 'group' : 'imposter';
    const heading = !voted
      ? imposters === 1 ? 'Here is the imposter' : 'Here are the imposters'
      : won
        ? 'The table wins'
        : imposters === 1
          ? 'The imposter got away'
          : caught === 1 ? 'One imposter got away' : 'The imposters got away';
    return h(
      'section',
      { class: 'party party--reveal', 'data-mode': 'imposter', 'data-phase': 'reveal', 'data-outcome': outcome },
      topBar(homeLink('Lineup', 'back'), `Imposter, round ${party.rounds}`),
      h('h1', { class: 'party__title', tabindex: -1, 'data-focus': true }, heading),
      h(
        'div',
        { class: 'card', 'data-open': 'true' },
        h('p', { class: 'card__role' }, 'The secret word was'),
        h('p', { class: 'card__text', 'data-word': true }, showName(dealt.word.word)),
        h('p', { class: 'card__role' }, `Imposters only saw the hint: ${dealt.word.hint}`),
      ),
      h(
        'ul',
        { class: 'seats seats--result' },
        ...names.map((name, seat) => {
          const isImposter = dealt.imposter[seat] as boolean;
          const accused = party.accused.includes(seat);
          return h(
            'li',
            { class: `seat seat--result${isImposter ? ' is-imposter' : ''}`, 'data-result': seat, 'data-imposter': String(isImposter) },
            h('span', { class: 'seat__name' }, isImposter ? icon('mask', { scale: 2 }) : null, name),
            h('span', { class: 'seat__state' }, isImposter ? 'Imposter' : 'Knew the word'),
            accused
              ? h(
                  'span',
                  { class: `seat__vote seat__vote--${isImposter ? 'right' : 'wrong'}` },
                  mark(isImposter ? 'check' : 'cross', 2),
                  h('span', {}, isImposter ? 'Voted out, good call' : 'Voted out, wrongly'),
                )
              : null,
          );
        }),
      ),
      h(
        'div',
        { class: 'actions actions--still' },
        h('button', { class: 'button button--primary', type: 'button', 'data-again': true, onclick: dealWords }, 'Deal again, same players'),
        h('button', { class: 'button button--quiet', type: 'button', 'data-change': true, onclick: () => go('setup') }, 'Change players'),
      ),
    );
  }

  function go(phase: Phase): void {
    coverCards();
    party.phase = phase;
    draw(true);
    window.scrollTo(0, 0);
  }

  function draw(withFocus: boolean): void {
    coverCards = () => undefined;
    const phase = party.dealt ? party.phase : 'setup';
    const view = phase === 'pass' ? passView() : phase === 'talk' ? talkView() : phase === 'reveal' ? revealView() : setupView();
    stage.show(view, 'Imposter', withFocus);
  }

  const onHidden = (): void => {
    if (document.visibilityState !== 'visible') coverCards();
  };
  document.addEventListener('visibilitychange', onHidden);
  draw(focus);

  return {
    dispose() {
      coverCards();
      document.removeEventListener('visibilitychange', onHidden);
    },
  };
}
