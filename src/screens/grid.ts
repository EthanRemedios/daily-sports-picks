import { h } from '../dom';
import { replay, shower } from '../fx';
import { NAME_LIMIT, cleanNames } from '../modes/imposter';
import { GRID_ROWS, award, gridOver, leaders, newGrid, openSquare, rowLevels, rowValue, showAnswer, type GridBank, type GridGame, type GridQuestion, type GridRows } from '../shared/grid';
import { formatNumber } from '../shared/format';
import { icon } from '../sprites';
import { homeLink, topBar } from '../views/common';
import type { Screen, Stage } from './types';

export const GRID_MIN_TEAMS = 2;
export const GRID_MAX_TEAMS = 4;

interface Table {
  typed: string[];
  rows: GridRows;
  game: GridGame | null;
  /** Boards dealt this visit, so a new game deals a new board. */
  dealt: number;
}

/** One table per tab. Nothing about it is stored. */
const table: Table = { typed: ['', ''], rows: 3, game: null, dealt: 0 };

/**
 * Big Board: four categories, rows worth 100 to 300 (or 500). A team picks a
 * square, the host reads it out, shows the answer and taps who got it.
 */
export function openGrid(stage: Stage, bank: GridBank, focus: boolean): Screen {
  const questions = new Map<string, GridQuestion>(bank.questions.map((question) => [question.id, question]));

  function setTeams(count: number): void {
    const next = Math.max(GRID_MIN_TEAMS, Math.min(GRID_MAX_TEAMS, count));
    while (table.typed.length < next) table.typed.push('');
    table.typed.length = next;
    draw(false);
    stage.root.querySelector<HTMLElement>('[data-count]')?.focus({ preventScroll: true });
    stage.announce(`${next} teams.`);
  }

  function start(): void {
    table.dealt += 1;
    table.game = newGrid(bank, table.rows, cleanNames(table.typed.map((name, i) => name || `Team ${i + 1}`)), `${stage.app.now()}|${table.dealt}`);
    draw(true);
    window.scrollTo(0, 0);
  }

  function again(): void {
    table.game = null;
    draw(true);
  }

  function pickSquare(row: number, column: number): void {
    const game = table.game as GridGame;
    if (!openSquare(game, row, column)) return;
    draw(true);
    window.scrollTo(0, 0);
  }

  function reveal(): void {
    showAnswer(table.game as GridGame);
    draw(true);
  }

  function give(team: number): void {
    const game = table.game as GridGame;
    const value = game.open ? rowValue(game.open.row) : 0;
    if (!award(game, team)) return;
    stage.announce(team >= 0 ? `${game.teams[team]?.name} take ${value}.` : 'Nobody takes it.');
    draw(true);
    window.scrollTo(0, 0);
    if (gridOver(game)) shower(40);
  }

  function scoreboard(game: GridGame): HTMLElement {
    return h(
      'ol',
      { class: 'scores scores--grid' },
      ...game.teams.map((team, i) => h('li', { class: 'scores__row', 'data-team': i }, h('span', { class: 'scores__name' }, team.name), h('span', { class: 'scores__points' }, formatNumber(team.score)))),
    );
  }

  function setupView(): HTMLElement {
    const count = table.typed.length;
    return h(
      'section',
      { class: 'party party--setup', 'data-mode': 'grid', 'data-phase': 'setup' },
      topBar(homeLink('Lineup', 'back'), 'Big Board'),
      h(
        'article',
        { class: 'sheet sheet--party', 'data-surface': 'mixed' },
        h('div', { class: 'prize' }, icon('grid', { scale: 4 })),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, 'Big Board'),
        h('p', { class: 'sheet__lede' }, 'Four categories, and the further down the board, the harder the question and the more it is worth. Teams take turns picking a square. One person hosts: read the question out, show the answer, and tap the team that got it.'),
        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label', id: 'grid-count' }, 'Teams'),
          h(
            'div',
            { class: 'stepper', role: 'group', 'aria-labelledby': 'grid-count' },
            h('button', { class: 'stepper__button', type: 'button', 'data-less': true, 'aria-label': 'One team fewer', ...(count <= GRID_MIN_TEAMS ? { disabled: true } : {}), onclick: () => setTeams(count - 1) }, '−'),
            h('output', { class: 'stepper__value', 'data-count': true, tabindex: -1, 'aria-live': 'off' }, String(count)),
            h('button', { class: 'stepper__button', type: 'button', 'data-more': true, 'aria-label': 'One team more', ...(count >= GRID_MAX_TEAMS ? { disabled: true } : {}), onclick: () => setTeams(count + 1) }, '+'),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label' }, 'Team names'),
          h(
            'div',
            { class: 'names' },
            ...table.typed.map((value, i) => {
              const input = h('input', { class: 'names__input', type: 'text', 'data-name': i, maxlength: NAME_LIMIT, autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', placeholder: `Team ${i + 1}`, 'aria-label': `Name of team ${i + 1}` });
              input.value = value;
              input.addEventListener('input', () => {
                table.typed[i] = input.value;
              });
              return input;
            }),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('p', { class: 'field__label', id: 'grid-rows' }, 'Board'),
          h(
            'div',
            { class: 'picker picker--wrap', role: 'group', 'aria-labelledby': 'grid-rows' },
            ...GRID_ROWS.map((rows) =>
              h(
                'button',
                {
                  class: 'chip',
                  type: 'button',
                  'data-rows': rows,
                  'aria-pressed': String(rows === table.rows),
                  onclick: () => {
                    table.rows = rows;
                    draw(false);
                    stage.root.querySelector<HTMLElement>(`[data-rows="${rows}"]`)?.focus({ preventScroll: true });
                  },
                },
                rows === 3 ? '12 squares (100–300)' : '20 squares (100–500)',
              ),
            ),
          ),
        ),
        h('button', { class: 'button button--primary', type: 'button', 'data-start': true, onclick: start }, 'Deal the board'),
      ),
    );
  }

  function boardView(game: GridGame): HTMLElement {
    const left = game.board.cells.length * game.board.categories.length - Object.keys(game.played).length;
    return h(
      'section',
      { class: 'party party--board', 'data-mode': 'grid', 'data-phase': 'board', 'data-left': left },
      topBar(homeLink('Lineup', 'back'), `Big Board, ${left} left`),
      scoreboard(game),
      h(
        'div',
        { class: 'board-grid', role: 'grid', 'aria-label': 'The board' },
        h('div', { class: 'board-grid__row', role: 'row' }, ...game.board.categories.map((category) => h('div', { class: 'board-grid__head', role: 'columnheader' }, category.name))),
        ...game.board.cells.map((row, r) =>
          h(
            'div',
            { class: 'board-grid__row', role: 'row' },
            ...row.map((_, c) => {
              const taken = game.played[`${r}:${c}`];
              const category = game.board.categories[c]?.name ?? '';
              return h(
                'button',
                {
                  class: `board-grid__cell${taken !== undefined ? ' is-played' : ''}`,
                  type: 'button',
                  role: 'gridcell',
                  'data-cell': `${r}:${c}`,
                  'aria-label': taken !== undefined ? `${category}, ${rowValue(r)}: played${taken >= 0 ? `, ${game.teams[taken]?.name}` : ''}` : `${category} for ${rowValue(r)}`,
                  ...(taken !== undefined ? { disabled: true } : {}),
                  onclick: () => pickSquare(r, c),
                },
                taken !== undefined ? (taken >= 0 ? (game.teams[taken]?.name.slice(0, 3) ?? '') : '—') : String(rowValue(r)),
              );
            }),
          ),
        ),
      ),
      h('h1', { class: 'sr-only', tabindex: -1, 'data-focus': true }, 'Pick a square'),
    );
  }

  function questionView(game: GridGame): HTMLElement {
    const open = game.open as NonNullable<GridGame['open']>;
    const question = questions.get(game.board.cells[open.row]?.[open.column] ?? '') as GridQuestion;
    const category = game.board.categories[open.column]?.name ?? '';
    const value = rowValue(open.row);
    return h(
      'section',
      { class: 'party party--question', 'data-mode': 'grid', 'data-phase': open.shown ? 'answer' : 'question', 'data-level': question.level },
      topBar(homeLink('Lineup', 'back'), `${category} for ${value}`),
      h(
        'article',
        { class: 'sheet sheet--party sheet--clue', 'data-surface': 'mixed' },
        h('p', { class: 'sheet__context' }, `${category} · ${value}`),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, question.ask),
        open.shown
          ? h(
              'div',
              { class: 'answer' },
              h('p', { class: 'answer__text', 'data-answer': true }, question.answer),
              question.detail ? h('p', { class: 'answer__detail' }, question.detail) : null,
              h('p', { class: 'field__label' }, 'Who got it?'),
              h(
                'div',
                { class: 'award' },
                ...game.teams.map((team, i) => h('button', { class: 'button', type: 'button', 'data-award': i, onclick: () => give(i) }, `${team.name} +${value}`)),
                h('button', { class: 'button button--quiet', type: 'button', 'data-award': -1, onclick: () => give(-1) }, 'Nobody'),
              ),
            )
          : h('button', { class: 'button button--primary', type: 'button', 'data-show': true, onclick: reveal }, 'Show the answer'),
      ),
      scoreboard(game),
    );
  }

  function finalView(game: GridGame): HTMLElement {
    const top = leaders(game);
    const names = top.map((i) => game.teams[i]?.name ?? '');
    return h(
      'section',
      { class: 'party party--final', 'data-mode': 'grid', 'data-phase': 'final' },
      topBar(homeLink('Lineup', 'back'), 'Big Board'),
      h(
        'article',
        { class: 'sheet sheet--party', 'data-surface': 'mixed' },
        h('div', { class: 'prize' }, icon('trophy', { scale: 4 })),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, names.length === 1 ? `${names[0]} win` : `A tie: ${names.join(' and ')}`),
        scoreboard(game),
        h('button', { class: 'button button--primary', type: 'button', 'data-again': true, onclick: again }, 'New board'),
      ),
    );
  }

  function draw(withFocus: boolean): void {
    const game = table.game;
    if (!game) stage.show(setupView(), 'Big Board', withFocus);
    else if (gridOver(game)) stage.show(finalView(game), 'Big Board: final score', withFocus);
    else if (game.open) stage.show(questionView(game), 'Big Board: question', withFocus);
    else stage.show(boardView(game), 'Big Board', withFocus);
    void replay;
    void rowLevels;
  }

  draw(focus);
  return {};
}
