import { record, takeNews } from '../celebrate';
import { h } from '../dom';
import { burst, replay } from '../fx';
import { statlineTier } from '../modes/tiers';
import { dailyChallengeUrl } from '../router';
import { LEAGUE_INFO } from '../shared/catalog';
import { dayOffset } from '../shared/games';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { pickTag, pickedId, type Pick } from '../shared/picks';
import type { PersonSeason } from '../shared/people';
import {
  STATLINE_GUESSES,
  cluesShown,
  guessStatLine,
  lineCells,
  newStatLine,
  statClues,
  statOver,
  statScore,
  statSolved,
  type StatClue,
  type StatLinePuzzle,
  type StatLineSet,
} from '../shared/statline';
import { statlineShareText, taggedShare } from '../share';
import { mark } from '../sprites';
import { store } from '../store';
import { lineupLink, newsBanner, shareBox, tierBadge, topBar } from '../views/common';
import { dailyShelf } from '../views/daily';
import { guessBox } from '../views/guess';
import { pickBar } from '../views/pick';
import { showName } from '../views/round';
import type { Screen, Stage } from './types';

export function statLinePuzzle(set: StatLineSet, day: string, from: string): StatLinePuzzle {
  return set.puzzles[dayOffset(day, from, set.puzzles.length)] as StatLinePuzzle;
}

/** One season as a row of numbers with their labels. */
function lineCard(puzzle: StatLinePuzzle, season: PersonSeason, lead: boolean): HTMLElement {
  return h(
    'div',
    { class: `line${lead ? ' line--lead' : ''}`, 'data-season': season.season },
    h('p', { class: 'line__season' }, `${season.seasonLabel} ${LEAGUE_INFO[puzzle.league].name}${season.seasonNote ? ` (${season.seasonNote})` : ''}`),
    h(
      'dl',
      { class: 'line__cells' },
      ...lineCells(puzzle.kind, season).map((cell) => h('div', { class: 'line__cell' }, h('dt', { class: 'line__label' }, cell.label), h('dd', { class: 'line__value' }, cell.value))),
    ),
  );
}

function clueItem(puzzle: StatLinePuzzle, clue: StatClue, fresh: boolean): HTMLElement {
  if (clue.kind === 'season') return h('li', { class: `clue clue--season${fresh ? ' is-new' : ''}`, 'data-clue': clue.kind }, lineCard(puzzle, clue.season, false));
  return h('li', { class: `clue${fresh ? ' is-new' : ''}`, 'data-clue': clue.kind }, clue.text);
}

/** A season's numbers. Name the player. */
export function openStatLine(stage: Stage, set: StatLineSet, from: string, day: string, pick: Pick, focus: boolean): Screen {
  const id = pickedId('statline', pick);
  const tag = pickTag(pick);
  const puzzle = statLinePuzzle(set, day, from);
  const names = set.names[puzzle.league] ?? [];
  const answer = names[puzzle.answer] ?? '';
  const clues = statClues(puzzle, answer);
  const game = newStatLine(day, puzzle, store.state<{ guesses: number[] }>(day, id));
  const title = `Stat Line${tag ? ` (${tag})` : ''}, ${formatDayShort(day)}`;
  const where = `Stat Line${tag ? ` · ${tag}` : ''}, ${formatDayCompact(day)}`;
  let message = '';
  let freshClue = -1;

  function keep(): void {
    store.saveState(day, id, { guesses: game.guesses });
    if (statOver(game)) record(day, id, statScore(game), STATLINE_GUESSES, stage.today);
  }

  function guess(index: number): void {
    const result = guessStatLine(game, index);
    if (result === 'ignored') return;
    if (result === 'repeat') {
      message = `You already tried ${showName(names[index] ?? '')}.`;
      stage.announce(message);
      draw(false);
      return;
    }
    keep();
    if (result === 'solved') {
      message = '';
      draw(true);
      stage.announce(`Correct. It is ${answer}.`);
      const subject = stage.root.querySelector('.sheet__subject');
      if (subject) burst(subject, 22);
      return;
    }
    if (result === 'lost') {
      message = '';
      draw(true);
      stage.announce(`Out of guesses. It was ${answer}.`);
      return;
    }
    freshClue = cluesShown(game) - 1;
    message = `Not ${showName(names[index] ?? '')}. A new clue is open.`;
    draw(false);
    stage.announce(`${message} ${clues[freshClue]?.kind === 'season' ? 'Another season.' : (clues[freshClue] as { text?: string })?.text ?? ''}`);
    replay(stage.root.querySelector('.sheet'), 'is-shaking');
    stage.root.querySelector<HTMLInputElement>('[data-guess]')?.focus({ preventScroll: true });
  }

  function guessesLeft(): HTMLElement {
    const left = STATLINE_GUESSES - game.guesses.length;
    return h(
      'p',
      { class: 'hud__count' },
      h('span', { class: 'pips', 'aria-hidden': 'true' }, ...Array.from({ length: STATLINE_GUESSES }, (_, i) => h('span', { class: `pip${i < game.guesses.length ? (game.guesses[i] === puzzle.answer ? ' is-hit' : ' is-miss') : ''}` }))),
      `${left} ${left === 1 ? 'guess' : 'guesses'} left`,
    );
  }

  function playing(): HTMLElement {
    const open = clues.slice(0, cluesShown(game));
    const tried = game.guesses.map((index) => names[index] ?? '');
    return h(
      'section',
      { class: 'statline', 'data-mode': 'statline', 'data-day': day, 'data-league': puzzle.league, 'data-guesses': game.guesses.length },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('statline', day, pick),
      h('div', { class: 'hud' }, guessesLeft()),
      h(
        'article',
        { class: 'sheet sheet--statline', 'data-surface': puzzle.league },
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, 'Whose season is this?'),
        lineCard(puzzle, puzzle.seasons[0] as PersonSeason, true),
        open.length > 0 ? h('ol', { class: 'clues' }, ...open.map((clue, i) => clueItem(puzzle, clue, i === freshClue))) : h('p', { class: 'sheet__hint' }, `Six guesses. Every miss opens a clue: another season, his position, his team and more. ${LEAGUE_INFO[puzzle.league].name} players only.`),
        tried.length > 0 ? h('p', { class: 'tried' }, 'Tried: ', ...tried.map((name, i) => h('span', { class: 'tried__name' }, `${i > 0 ? ', ' : ''}${showName(name)}`))) : null,
        h('p', { class: 'plate__status', role: 'status' }, message),
        guessBox({ id: 'statline-guess', label: 'Your guess', names, taken: (name) => tried.includes(name), pick: (index) => guess(index), none: `No ${LEAGUE_INFO[puzzle.league].name} player by that name in this game.` }),
      ),
    );
  }

  function finished(): HTMLElement {
    const solved = statSolved(game);
    const score = statScore(game);
    const text = statlineShareText(day, game.guesses.length, solved, STATLINE_GUESSES, dailyChallengeUrl(stage.app.pageUrl(), 'statline', day, pick));
    return h(
      'section',
      { class: 'result result--statline', 'data-mode': 'statline', 'data-day': day, 'data-league': puzzle.league, 'data-solved': String(solved), 'data-score': score },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('statline', day, pick),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': puzzle.league },
        h('p', { class: `verdict verdict--${solved ? 'hit' : 'miss'}` }, h('span', { class: 'verdict__mark' }, mark(solved ? 'check' : 'cross', 3)), h('span', { class: 'verdict__text' }, solved ? 'You got him' : 'Not this time')),
        h('p', { class: 'sheet__subject', 'data-answer': true }, showName(answer)),
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__number score__number--small' }, solved ? (game.guesses.length === 1 ? 'First guess' : `${game.guesses.length} guesses`) : 'Out of guesses')),
        tierBadge(statlineTier(score)),
        newsBanner(takeNews(day, id), { bestText: 'Your fewest guesses yet' }),
        lineCard(puzzle, puzzle.seasons[0] as PersonSeason, true),
        h('ol', { class: 'clues clues--all' }, ...clues.map((clue) => clueItem(puzzle, clue, false))),
        shareBox(taggedShare(text, tag)),
      ),
      dailyShelf(day, stage.today, 'statline'),
    );
  }

  function draw(withFocus: boolean): void {
    if (statOver(game)) stage.show(finished(), `Result, ${title}`, withFocus);
    else stage.show(playing(), title, withFocus);
    freshClue = -1;
  }

  if (statOver(game)) keep();
  draw(focus);
  return {};
}
