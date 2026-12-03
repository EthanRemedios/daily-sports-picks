import { record, takeNews } from '../celebrate';
import { h, srOnly } from '../dom';
import { burst, replay } from '../fx';
import { dayShown } from '../modes/daily';
import { SQUAD_MISTAKES, clearPicks, newSquads, saveSquads, shuffleTiles, squadPuzzle, squadsMissed, squadsOver, squadsScore, squadsTier, squadsWon, submitSquad, togglePick, type SquadSaved } from '../modes/squads';
import { dailyChallengeUrl } from '../router';
import { LEAGUE_INFO } from '../shared/catalog';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { SQUAD_GROUPS, SQUAD_SIZE, type SquadSet } from '../shared/games';
import { squadsShareText, taggedShare } from '../share';
import { pickTag, pickedId, type Pick } from '../shared/picks';
import { pickBar } from '../views/pick';
import { icon, mark } from '../sprites';
import { store } from '../store';
import { lineupLink, newsBanner, shareBox, tierBadge, topBar } from '../views/common';
import { dailyShelf } from '../views/daily';
import { showName } from '../views/round';
import type { Screen, Stage } from './types';

/** A shape beside each color, so the four groups never rely on color alone. */
const GROUP_SHAPE = ['●', '■', '▲', '◆'];

/** Sixteen players, four hidden groups of four. */
export function openSquads(stage: Stage, set: SquadSet, from: string, day: string, pick: Pick, focus: boolean): Screen {
  // Nothing else on the site is tied to a day's puzzles any more, so nothing has to step aside.
  const shown = dayShown(null);
  /** Results and progress are kept per pick: each pick is its own puzzle. */
  const id = pickedId('squads', pick);
  const tag = pickTag(pick);
  const puzzle = squadPuzzle(set, day, from, shown);
  const game = newSquads(day, puzzle, set.id, store.state<SquadSaved>(day, id));
  const title = `Squads${tag ? ` (${tag})` : ''}, ${formatDayShort(day)}`;
  const where = `Squads${tag ? ` · ${tag}` : ''}, ${formatDayCompact(day)}`;
  let message = '';
  /** The group found by the latest guess, so only it makes an entrance. */
  let fresh = -1;
  /** True right after a wrong guess, so the pip just spent can show it. */
  let slipped = false;

  function keep(): void {
    store.saveState(day, id, saveSquads(game));
    if (squadsOver(game)) record(day, id, squadsScore(game), SQUAD_GROUPS, stage.today);
  }

  function say(text: string): void {
    message = text;
    stage.announce(text);
  }

  /** Bring the grid in line with the picks without rebuilding it, so nothing flickers under a finger. */
  function paintPicks(): void {
    for (const tile of stage.root.querySelectorAll<HTMLElement>('[data-tile]')) {
      const on = game.picked.includes(tile.dataset.tile ?? '');
      tile.classList.toggle('is-picked', on);
      tile.setAttribute('aria-pressed', String(on));
    }
    const status = stage.root.querySelector('.squads__status');
    if (status) status.textContent = message || `${game.picked.length} of ${SQUAD_SIZE} picked`;
    const clear = stage.root.querySelector<HTMLButtonElement>('[data-clear]');
    if (clear) clear.disabled = game.picked.length === 0;
    const send = stage.root.querySelector<HTMLButtonElement>('[data-submit]');
    if (send) send.disabled = game.picked.length !== SQUAD_SIZE;
  }

  function toggle(name: string): void {
    if (!togglePick(game, name)) return;
    message = '';
    paintPicks();
  }

  function submit(): void {
    const picked = [...game.picked];
    const result = submitSquad(game);
    if (result.kind === 'ignored') return;
    if (result.kind === 'repeat') {
      say('You already tried those four.');
      draw(false);
      return;
    }
    keep();
    fresh = result.kind === 'solved' ? result.group : -1;
    slipped = result.kind !== 'solved';
    if (result.kind === 'solved') {
      const group = puzzle.groups[result.group];
      say(squadsWon(game) ? `Solved. Last group: ${group?.label}.` : `Correct: ${group?.label}.`);
      draw(squadsOver(game));
      const bar = stage.root.querySelector(`[data-group="${result.group}"]`);
      if (bar) burst(bar, squadsWon(game) ? 22 : 12);
      if (squadsOver(game)) window.scrollTo(0, 0);
      else stage.root.querySelector<HTMLElement>('[data-tile]')?.focus({ preventScroll: true });
      return;
    }
    const left = SQUAD_MISTAKES - game.mistakes;
    if (squadsOver(game)) {
      say('Out of guesses. Here are the groups.');
      draw(true);
      window.scrollTo(0, 0);
      return;
    }
    say(`${result.kind === 'close' ? 'One away.' : 'Not a group.'} ${left === 1 ? '1 mistake left.' : `${left} mistakes left.`}`);
    draw(false);
    replay(stage.root.querySelector('.grid'), 'is-shaking');
    stage.root.querySelector<HTMLElement>(`[data-tile="${CSS.escape(picked[0] ?? '')}"]`)?.focus({ preventScroll: true });
  }

  function groupBar(index: number, missed: boolean): HTMLElement {
    const group = puzzle.groups[index];
    return h(
      'li',
      { class: `squad squad--${index}${missed ? ' is-missed' : ''}${index === fresh ? ' is-new' : ''}`, 'data-group': index },
      h('p', { class: 'squad__label' }, h('span', { class: 'squad__shape', 'aria-hidden': 'true' }, GROUP_SHAPE[index] ?? ''), group?.label ?? '', missed ? srOnly(' (not found)') : null),
      h('p', { class: 'squad__names' }, showName((group?.members ?? []).join(', '))),
    );
  }

  function view(): HTMLElement {
    const over = squadsOver(game);
    const won = squadsWon(game);
    const left = SQUAD_MISTAKES - game.mistakes;
    const scopeName = puzzle.scope === 'mixed' ? 'All three leagues' : `${LEAGUE_INFO[puzzle.scope].name} players`;
    const text = squadsShareText(day, game.guesses, game.solved.length, game.mistakes, dailyChallengeUrl(stage.app.pageUrl(), 'squads', day, pick));
    return h(
      'section',
      { class: over ? 'squads result result--squads' : 'squads', 'data-mode': 'squads', 'data-day': day, 'data-solved': game.solved.length, 'data-mistakes': game.mistakes, 'data-over': String(over) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('squads', day, pick),
      over
        ? null
        : h(
            'div',
            { class: 'hud' },
            h('p', { class: 'hud__count' }, icon('grid', { scale: 2 }), h('strong', { class: 'hud__number' }, String(game.solved.length)), ` of ${SQUAD_GROUPS} found`),
            h(
              'p',
              { class: 'hud__note' },
              'Mistakes left ',
              h('span', { class: 'pips', 'aria-hidden': 'true' }, ...Array.from({ length: SQUAD_MISTAKES }, (_, i) => h('span', { class: `pip${i < left ? '' : ' is-spent'}${slipped && i === left ? ' is-new' : ''}` }))),
              srOnly(String(left)),
            ),
          ),
      h(
        'article',
        { class: over ? 'sheet sheet--squads sheet--result' : 'sheet sheet--squads', 'data-surface': puzzle.scope },
        over
          ? h(
              'p',
              { class: `verdict verdict--${won ? 'hit' : 'miss'}` },
              h('span', { class: 'verdict__mark' }, mark(won ? 'check' : 'cross', 3)),
              h('span', { class: 'verdict__text' }, won ? (game.mistakes === 0 ? 'A perfect grid' : 'Solved') : 'Out of guesses'),
            )
          : h('p', { class: 'sheet__context' }, scopeName),
        h(
          'h1',
          { class: over ? 'score' : 'sheet__ask', tabindex: -1, 'data-focus': true },
          over
            ? h('span', { class: 'score__number score__number--small' }, won ? (game.mistakes === 0 ? 'No mistakes' : game.mistakes === 1 ? '1 mistake' : `${game.mistakes} mistakes`) : `${game.solved.length} of ${SQUAD_GROUPS} groups`)
            : 'Find four groups of four',
        ),
        over ? tierBadge(squadsTier(game)) : h('p', { class: 'sheet__hint' }, 'Pick four players who share something, then submit. Four mistakes and the grid is over.'),
        over ? newsBanner(takeNews(day, id), { best: false }) : null,
        game.solved.length > 0 || over
          ? h('ol', { class: 'squad-list', 'aria-label': 'Groups' }, ...game.solved.map((index) => groupBar(index, false)), ...(over ? squadsMissed(game).map((index) => groupBar(index, true)) : []))
          : null,
        over
          ? null
          : h(
              'div',
              { class: 'grid', role: 'group', 'aria-label': 'Players' },
              ...game.tiles.map((name) =>
                h(
                  'button',
                  { class: `grid__tile${game.picked.includes(name) ? ' is-picked' : ''}`, type: 'button', 'data-tile': name, 'aria-pressed': String(game.picked.includes(name)), onclick: () => toggle(name) },
                  showName(name),
                ),
              ),
            ),
        over ? null : h('p', { class: 'squads__status', role: 'status' }, message || `${game.picked.length} of ${SQUAD_SIZE} picked`),
        over
          ? null
          : h(
              'div',
              { class: 'squads__actions' },
              h(
                'button',
                {
                  class: 'button button--quiet',
                  type: 'button',
                  'data-shuffle': true,
                  onclick: () => {
                    shuffleTiles(game);
                    keep();
                    draw(false);
                  },
                },
                'Shuffle',
              ),
              h(
                'button',
                {
                  class: 'button button--quiet',
                  type: 'button',
                  'data-clear': true,
                  ...(game.picked.length === 0 ? { disabled: true } : {}),
                  onclick: () => {
                    clearPicks(game);
                    message = '';
                    paintPicks();
                    stage.root.querySelector<HTMLElement>('[data-tile]')?.focus({ preventScroll: true });
                  },
                },
                'Clear',
              ),
              h('button', { class: 'button button--primary', type: 'button', 'data-submit': true, ...(game.picked.length === SQUAD_SIZE ? {} : { disabled: true }), onclick: submit }, 'Submit'),
            ),
        over ? shareBox(taggedShare(text, tag)) : null,
      ),
      over ? dailyShelf(day, stage.today, 'squads') : null,
    );
  }

  function draw(withFocus: boolean): void {
    stage.show(view(), squadsOver(game) ? `Result, ${title}` : title, withFocus);
    // An entrance is made once.
    fresh = -1;
    slipped = false;
  }

  if (squadsOver(game)) keep();
  draw(focus);

  return {
    onKey(event) {
      if (squadsOver(game)) return false;
      if (event.key === 'Enter' && game.picked.length === SQUAD_SIZE && !(event.target instanceof HTMLButtonElement)) {
        submit();
        return true;
      }
      return false;
    },
  };
}
