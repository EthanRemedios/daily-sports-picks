import { combinedNote, standingLine } from '../copy';
import { h, srOnly } from '../dom';
import { counted, replay, shower } from '../fx';
import {
  BULLSEYE_POINTS,
  CLOSEST_DEFAULT_ROUNDS,
  CLOSEST_MAX_PLAYERS,
  CLOSEST_MIN_PLAYERS,
  CLOSEST_ROUNDS,
  CLOSEST_SCOPES,
  allIn,
  champions,
  guesser,
  judgeRound,
  lastRound,
  lockGuess,
  newClosest,
  nextRound,
  parseGuess,
  promptsFrom,
  standings,
  type ClosestGame,
  type ClosestScope,
  type Verdict,
} from '../modes/closest';
import { NAME_LIMIT, cleanNames } from '../modes/imposter';
import { seasonContext, statInfo } from '../shared/catalog';
import type { ArcadePool } from '../shared/extras';
import { formatNumber, formatUnits, ordinal } from '../shared/format';
import { icon, mark } from '../sprites';
import { homeLink, sourceLine, topBar } from '../views/common';
import { showName } from '../views/round';
import type { Screen, Stage } from './types';

type Phase = 'setup' | 'guess' | 'reveal' | 'final';

interface Table {
  phase: Phase;
  /** What is typed in the name boxes. Tidied when a game starts. */
  typed: string[];
  rounds: number;
  scope: ClosestScope;
  game: ClosestGame | null;
  /** Totals already asked this sitting, across games. */
  used: Set<string>;
}

/** One table of players per tab. Nothing about it is stored. */
const table: Table = { phase: 'setup', typed: ['', ''], rounds: CLOSEST_DEFAULT_ROUNDS, scope: 'any', game: null, used: new Set() };

/**
 * Closest Wins: everyone secretly guesses one player's total, the phone goes
 * round the table, and the nearest guess takes the point.
 */
export function openClosest(stage: Stage, pool: ArcadePool, focus: boolean): Screen {
  const prompts = promptsFrom(pool.questions);

  function setPlayers(count: number): void {
    const next = Math.max(CLOSEST_MIN_PLAYERS, Math.min(CLOSEST_MAX_PLAYERS, count));
    while (table.typed.length < next) table.typed.push('');
    table.typed.length = next;
    draw(false);
    stage.root.querySelector<HTMLElement>('[data-count]')?.focus({ preventScroll: true });
    stage.announce(`${next} players.`);
  }

  function start(): void {
    table.game = newClosest(cleanNames(table.typed), table.rounds, table.scope, prompts, table.used);
    go('guess');
  }

  function go(phase: Phase): void {
    table.phase = phase;
    draw(true);
    window.scrollTo(0, 0);
    if (phase === 'guess') stage.root.querySelector<HTMLElement>('[data-guess]')?.focus({ preventScroll: true });
    if (phase === 'final') shower(40);
  }

  function chips<T extends string | number>(label: string, id: string, attr: string, options: ReadonlyArray<{ value: T; text: string }>, current: T, pick: (value: T) => void): HTMLElement {
    return h(
      'div',
      { class: 'field' },
      h('p', { class: 'field__label', id }, label),
      h(
        'div',
        { class: 'picker picker--wrap', role: 'group', 'aria-labelledby': id },
        ...options.map((option) =>
          h(
            'button',
            {
              class: 'chip',
              type: 'button',
              [attr]: option.value,
              'aria-pressed': String(option.value === current),
              onclick: () => {
                pick(option.value);
                draw(false);
                stage.root.querySelector<HTMLElement>(`[${attr}="${option.value}"]`)?.focus({ preventScroll: true });
              },
            },
            option.text,
          ),
        ),
      ),
    );
  }

  function setupView(): HTMLElement {
    const count = table.typed.length;
    return h(
      'section',
      { class: 'party party--setup', 'data-mode': 'closest', 'data-phase': 'setup' },
      topBar(homeLink('Lineup', 'back'), 'Closest Wins'),
      h(
        'article',
        { class: 'sheet sheet--party', 'data-surface': 'mixed' },
        h('div', { class: 'prize' }, icon('target', { scale: 4 })),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, 'Closest Wins'),
        h('p', { class: 'sheet__lede' }, 'One player, one season, one number. Pass the phone so everyone can guess in secret. The closest guess takes the point, and a guess that is exactly right takes two.'),
        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label', id: 'closest-count' }, 'Players'),
          h(
            'div',
            { class: 'stepper', role: 'group', 'aria-labelledby': 'closest-count' },
            h('button', { class: 'stepper__button', type: 'button', 'data-less': true, 'aria-label': 'One player fewer', ...(count <= CLOSEST_MIN_PLAYERS ? { disabled: true } : {}), onclick: () => setPlayers(count - 1) }, '−'),
            h('output', { class: 'stepper__value', 'data-count': true, tabindex: -1, 'aria-live': 'off' }, String(count)),
            h('button', { class: 'stepper__button', type: 'button', 'data-more': true, 'aria-label': 'One player more', ...(count >= CLOSEST_MAX_PLAYERS ? { disabled: true } : {}), onclick: () => setPlayers(count + 1) }, '+'),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label' }, 'Names'),
          h(
            'div',
            { class: 'names' },
            ...table.typed.map((value, i) => {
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
                table.typed[i] = input.value;
              });
              return input;
            }),
          ),
        ),
        chips('Rounds', 'closest-rounds', 'data-rounds', CLOSEST_ROUNDS.map((value) => ({ value, text: String(value) })), table.rounds, (value) => {
          table.rounds = value;
        }),
        chips('Numbers from', 'closest-scope', 'data-scope', CLOSEST_SCOPES.map((scope) => ({ value: scope.id, text: scope.name })), table.scope, (value) => {
          table.scope = value;
        }),
        h('button', { class: 'button button--primary', type: 'button', 'data-start': true, onclick: start }, 'Start'),
      ),
    );
  }

  /** The total everyone is guessing, the same on the guessing and the reveal screens. */
  function promptHead(game: ClosestGame, heading: 'h1' | 'h2'): HTMLElement[] {
    const { prompt } = game;
    const stat = statInfo(prompt.league, prompt.stat);
    return [
      h('p', { class: 'sheet__context' }, seasonContext(prompt.league, prompt.seasonLabel, prompt.seasonNote)),
      h('p', { class: 'sheet__subject' }, showName(prompt.subject.name)),
      h(heading, { class: 'sheet__ask', ...(heading === 'h1' ? { tabindex: -1, 'data-focus': true } : {}) }, `How many ${stat.name}?`),
    ];
  }

  function where(game: ClosestGame): string {
    return `Closest Wins, round ${game.round + 1} of ${game.rounds}`;
  }

  function lock(): void {
    const game = table.game as ClosestGame;
    const seat = guesser(game);
    const input = stage.root.querySelector<HTMLInputElement>('[data-guess]');
    if (seat === null || !input) return;
    if (!lockGuess(game, parseGuess(input.value))) {
      const error = stage.root.querySelector('.turn__error');
      if (error) error.textContent = 'Type a whole number, like 27 or 4,100.';
      stage.announce('Type a whole number.');
      replay(stage.root.querySelector('.turn'), 'is-shaking');
      input.focus({ preventScroll: true });
      return;
    }
    // The number leaves the page before the phone changes hands.
    input.value = '';
    if (allIn(game)) {
      const verdict = judgeRound(game) as Verdict;
      go('reveal');
      const stat = statInfo(game.prompt.league, game.prompt.stat);
      const names = verdict.winners.map((winner) => game.names[winner]).join(' and ');
      stage.announce(`The real total: ${formatUnits(game.prompt.subject.value, stat)}. Closest: ${names}.`);
      return;
    }
    const next = guesser(game) as number;
    draw(false);
    stage.announce(`${game.names[seat]} is in. ${game.names[next]}, your turn.`);
    stage.root.querySelector<HTMLElement>('[data-guess]')?.focus({ preventScroll: true });
  }

  function guessView(): HTMLElement {
    const game = table.game as ClosestGame;
    const seat = guesser(game) as number;
    const stat = statInfo(game.prompt.league, game.prompt.stat);
    const input = h('input', {
      class: 'guess__input turn__input',
      id: 'closest-guess',
      type: 'text',
      inputmode: 'numeric',
      autocomplete: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
      maxlength: 7,
      'data-guess': true,
      'aria-describedby': 'closest-hint',
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        lock();
      }
    });
    return h(
      'section',
      { class: 'party party--guess', 'data-mode': 'closest', 'data-phase': 'guess', 'data-round': game.round + 1, 'data-turn': seat, 'data-key': game.prompt.key },
      topBar(homeLink('Lineup', 'back'), where(game)),
      h('article', { class: 'sheet sheet--closest', 'data-surface': game.prompt.league }, ...promptHead(game, 'h1'), stat.explain ? h('p', { class: 'sheet__explain' }, stat.explain) : null),
      h(
        'div',
        { class: 'turn', 'data-seat': seat },
        h('label', { class: 'turn__who', for: 'closest-guess' }, h('span', { 'data-guesser': true }, game.names[seat] as string), ', your guess'),
        h('p', { class: 'turn__hint', id: 'closest-hint' }, 'Type a number and lock it in. Keep the screen to yourself.'),
        h('div', { class: 'turn__entry' }, input, h('button', { class: 'button button--primary', type: 'button', 'data-lock': true, onclick: lock }, 'Lock it in')),
        h('p', { class: 'turn__error', role: 'status' }),
      ),
      h(
        'ul',
        { class: 'locks', 'aria-label': 'Who has guessed' },
        ...game.turns.map((other) => {
          const locked = game.guesses[other] !== null;
          return h(
            'li',
            { class: `lock${locked ? ' is-in' : ''}${other === seat ? ' is-up' : ''}`, 'data-lock-seat': other },
            h('span', { class: 'lock__name' }, game.names[other] as string),
            h('span', { class: 'lock__state' }, locked ? mark('check', 2) : null, locked ? 'In' : other === seat ? 'Guessing' : 'Waiting'),
          );
        }),
      ),
    );
  }

  function scoreList(game: ClosestGame, gained: ReadonlyMap<number, number>): HTMLElement {
    return h(
      'ol',
      { class: 'scores', 'aria-label': 'Scores' },
      ...standings(game).map((entry) =>
        h(
          'li',
          { class: `scores__row${entry.place === 1 && entry.score > 0 ? ' is-top' : ''}`, 'data-seat': entry.seat, 'data-score': entry.score },
          h('span', { class: 'scores__place' }, ordinal(entry.place)),
          h('span', { class: 'scores__name' }, game.names[entry.seat] as string),
          gained.has(entry.seat) ? h('span', { class: 'scores__gain' }, `+${gained.get(entry.seat)}`) : null,
          h('span', { class: 'scores__score' }, String(entry.score), srOnly(entry.score === 1 ? ' point' : ' points')),
        ),
      ),
    );
  }

  function revealView(): HTMLElement {
    const game = table.game as ClosestGame;
    const verdict = judgeRound(game) as Verdict;
    const { prompt } = game;
    const stat = statInfo(prompt.league, prompt.stat);
    const standing = standingLine(prompt.league, prompt.stat, prompt.subject);
    const combined = combinedNote(prompt.subject);
    const gained = new Map(verdict.winners.map((seat) => [seat, verdict.points] as const));
    const guesses = h(
      'ol',
      { class: 'guesses', 'aria-label': 'Guesses, closest first' },
      ...verdict.order.map((seat) => {
        const off = verdict.off[seat] as number;
        const won = verdict.winners.includes(seat);
        return h(
          'li',
          { class: `guesses__row${won ? ' is-winner' : ''}`, 'data-seat': seat, 'data-off': off, 'data-won': String(won) },
          h('span', { class: 'guesses__name' }, won ? icon('star', { scale: 2 }) : null, game.names[seat] as string, won ? srOnly(' (closest)') : null),
          h('span', { class: 'guesses__guess' }, formatNumber(game.guesses[seat] as number)),
          h('span', { class: 'guesses__off' }, off === 0 ? 'Exactly right' : `off by ${formatNumber(off)}`),
          won ? h('span', { class: 'guesses__gain' }, `+${verdict.points}`, srOnly(verdict.points === 1 ? ' point' : ' points')) : null,
        );
      }),
    );
    // The list fills from the farthest guess up to the winner. Set through the CSSOM so a strict style policy allows it.
    guesses.style.setProperty('--n', String(verdict.order.length));
    return h(
      'section',
      { class: 'party party--reveal', 'data-mode': 'closest', 'data-phase': 'reveal', 'data-round': game.round + 1, 'data-value': prompt.subject.value, 'data-winners': verdict.winners.join(',') },
      topBar(homeLink('Lineup', 'back'), where(game)),
      h(
        'article',
        { class: 'sheet sheet--closest sheet--result', 'data-surface': prompt.league },
        h('p', { class: 'sheet__context' }, seasonContext(prompt.league, prompt.seasonLabel, prompt.seasonNote)),
        h('p', { class: 'sheet__subject' }, showName(prompt.subject.name)),
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__lead' }, 'The real total')),
        // The number counts up; the heading that takes focus does not change under a screen reader.
        h('p', { class: 'score__number score__number--small bigtotal', 'data-total': prompt.subject.value }, counted(prompt.subject.value)),
        h('p', { class: 'bigtotal__unit' }, stat.name),
        verdict.points === BULLSEYE_POINTS ? h('p', { class: 'reveal__tag' }, 'Bullseye') : null,
        standing ? h('p', { class: 'kicker' }, icon('star', { scale: 2 }), h('span', {}, standing)) : null,
        combined ? h('p', { class: 'reveal__line' }, showName(combined)) : null,
        guesses,
        sourceLine(pool.sources[prompt.source]),
      ),
      h('h2', { class: 'subhead' }, lastRound(game) ? 'Scores going into the finish' : `Scores after round ${game.round + 1}`),
      scoreList(game, gained),
      h(
        'div',
        { class: 'actions actions--still' },
        h(
          'button',
          {
            class: 'button button--primary',
            type: 'button',
            'data-next': true,
            onclick: () => {
              if (lastRound(game)) go('final');
              else if (nextRound(game, prompts)) go('guess');
            },
          },
          lastRound(game) ? 'See who won' : 'Next round',
        ),
      ),
    );
  }

  function finalView(): HTMLElement {
    const game = table.game as ClosestGame;
    const top = champions(game).map((seat) => game.names[seat] as string);
    const heading = top.length === 1 ? `${top[0]} wins` : top.length === game.names.length ? 'All square' : `${top.slice(0, -1).join(', ')} and ${top.at(-1)} share it`;
    return h(
      'section',
      { class: 'party party--final', 'data-mode': 'closest', 'data-phase': 'final', 'data-champions': champions(game).join(',') },
      topBar(homeLink('Lineup', 'back'), 'Closest Wins'),
      h('div', { class: 'prize' }, icon('trophy', { scale: 4 })),
      h('h1', { class: 'party__title', tabindex: -1, 'data-focus': true }, heading),
      h('p', { class: 'party__lede' }, `${game.rounds} rounds played.`),
      scoreList(game, new Map()),
      h(
        'div',
        { class: 'actions actions--still' },
        h('button', { class: 'button button--primary', type: 'button', 'data-again': true, onclick: start }, 'Play again, same players'),
        h('button', { class: 'button button--quiet', type: 'button', 'data-change': true, onclick: () => go('setup') }, 'Change players'),
      ),
    );
  }

  function draw(withFocus: boolean): void {
    const phase = table.game ? table.phase : 'setup';
    const view = phase === 'guess' ? guessView() : phase === 'reveal' ? revealView() : phase === 'final' ? finalView() : setupView();
    stage.show(view, 'Closest Wins', withFocus);
  }

  draw(focus);

  return {
    onKey(event) {
      // Typing happens in the number box, which keeps its own keys. This is for moving on with the keyboard.
      if (table.game && table.phase === 'reveal' && (event.key === 'ArrowRight' || event.key === 'n' || event.key === 'N')) {
        stage.root.querySelector<HTMLElement>('[data-next]')?.click();
        return true;
      }
      return false;
    },
  };
}
