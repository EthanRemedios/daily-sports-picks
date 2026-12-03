import { record, takeNews } from '../celebrate';
import { h, srOnly } from '../dom';
import { burst, replay } from '../fx';
import { CUTS_BEST, advanceCut, cutsAt, cutsBoards, cutsOver, cutsPoints, cutsResult, cutsScore, cutsTier, newCuts, pickCut, saveCuts, type CutsResult, type CutsSaved } from '../modes/cuts';
import { dayShown } from '../modes/daily';
import { dailyChallengeUrl } from '../router';
import { LEAGUE_INFO, leaderNoun, seasonContext, statInfo, type League } from '../shared/catalog';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { formatNumber, ordinal } from '../shared/format';
import { onBoard, type CutsBoard, type CutsSet } from '../shared/games';
import { cutsShareText, taggedShare } from '../share';
import { pickTag, pickedId, type Pick } from '../shared/picks';
import { pickBar } from '../views/pick';
import { icon, mark } from '../sprites';
import { store } from '../store';
import { lineupLink, newsBanner, shareBox, sourceLine, tierBadge, topBar } from '../views/common';
import { dailyShelf } from '../views/daily';
import { guessBox } from '../views/guess';
import { nextButton, showName } from '../views/round';
import { isNextKey, settleReveal, type Screen, type Stage } from './types';

function askLine(board: CutsBoard): string {
  const noun = leaderNoun(board.league, board.stat);
  return `Name a ${noun.one} in the top 10 for ${statInfo(board.league, board.stat).name}`;
}

/** One sentence on how the answer did. Never claims more than the records can back. */
function detailLine(board: CutsBoard, names: readonly string[], pick: number | null, result: CutsResult): string {
  const stat = statInfo(board.league, board.stat).name;
  const name = pick === null ? '' : (names[pick] as string);
  if (result.kind === 'pass') return 'No answer on this one.';
  if (result.kind === 'board') {
    const { place, tied, value, points } = result.row;
    return `${name} finished ${tied ? 'tied for ' : ''}${ordinal(place)} with ${formatNumber(value)} ${stat}. ${points} points.`;
  }
  if (result.kind === 'near') {
    // The last totals kept may be level with players who were not kept, so no place is claimed for them.
    const last = board.rows.at(-1)?.[1];
    if (result.value === last) return `${name} had ${formatNumber(result.value)} ${stat}: among the leaders, but outside the top ten.`;
    return `${name} finished ${result.tied ? 'tied for ' : ''}${ordinal(result.place)} with ${formatNumber(result.value)} ${stat}: outside the top ten.`;
  }
  return `${name} is not among the ${board.rows.length} leaders counted for that season.`;
}

/** Three leaderboards a day. Name anyone on each; the deeper the cut, the more it is worth. */
export function openCuts(stage: Stage, set: CutsSet, from: string, day: string, pick: Pick, focus: boolean): Screen {
  // Nothing else on the site is tied to a day's puzzles any more, so nothing has to step aside.
  const shown = dayShown(null);
  /** Results and progress are kept per pick: each pick is its own puzzle. */
  const id = pickedId('cuts', pick);
  const tag = pickTag(pick);
  const game = newCuts(day, cutsBoards(set, day, from, shown), store.state<CutsSaved>(day, id));
  const title = `Deep Cuts${tag ? ` (${tag})` : ''}, ${formatDayShort(day)}`;
  const where = `Deep Cuts${tag ? ` · ${tag}` : ''}, ${formatDayCompact(day)}`;

  function keep(): void {
    store.saveState(day, id, saveCuts(game));
    if (cutsOver(game)) record(day, id, cutsScore(game), CUTS_BEST, stage.today);
  }

  function answerWith(name: number | null): void {
    const at = cutsAt(game);
    if (!pickCut(game, name)) return;
    keep();
    const board = game.boards[at] as CutsBoard;
    const result = cutsResult(game, at) as CutsResult;
    draw(false);
    stage.announce(`${result.kind === 'board' ? 'On the board.' : 'Not on the board.'} ${detailLine(board, set.names[board.league], name, result)}`);
    settleReveal(stage.root);
    const row = stage.root.querySelector('.board__row.is-picked');
    if (result.kind === 'board' && row) burst(row, 10 + Math.round(result.row.points / 10));
    else replay(stage.root.querySelector('.sheet'), 'is-shaking');
  }

  function next(): void {
    if (!advanceCut(game)) return;
    keep();
    stage.announce('');
    draw(true);
    window.scrollTo(0, 0);
  }

  function boardList(board: CutsBoard, picked: number | null): HTMLElement {
    const names = set.names[board.league];
    const unit = statInfo(board.league, board.stat).name;
    return h(
      'ol',
      { class: 'board', 'aria-label': `The top ten, ${board.seasonLabel}` },
      ...onBoard(board).map((row) =>
        h(
          'li',
          { class: `board__row${row.name === picked ? ' is-picked' : ''}` },
          h('span', { class: 'board__place' }, `${row.place}${row.tied ? '=' : ''}`, srOnly(row.tied ? ' (tied)' : '')),
          h('span', { class: 'board__name' }, showName(names[row.name] as string), row.name === picked ? srOnly(' (your answer)') : null),
          h('span', { class: 'board__value' }, formatNumber(row.value), srOnly(` ${unit}`)),
          h('span', { class: 'board__points' }, `${row.points}`, srOnly(' points')),
        ),
      ),
    );
  }

  function playing(): HTMLElement {
    const at = cutsAt(game);
    const board = game.boards[at] as CutsBoard;
    const names = set.names[board.league];
    const result = game.revealed ? (cutsResult(game, at) as CutsResult) : null;
    const pickAt = game.revealed ? (game.picks[at] as number | null) : null;
    const stat = statInfo(board.league, board.stat);
    const last = at === game.boards.length - 1;
    const hit = result?.kind === 'board';
    return h(
      'section',
      { class: 'cuts', 'data-mode': 'cuts', 'data-day': day, 'data-board': at + 1, 'data-revealed': String(game.revealed), 'data-score': cutsScore(game) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('cuts', day, pick),
      h(
        'div',
        { class: 'hud' },
        h('p', { class: 'hud__count' }, icon('board', { scale: 2 }), 'Board ', h('strong', { class: 'hud__number' }, String(at + 1)), ` of ${game.boards.length}`),
        h('p', { class: 'hud__note' }, `${cutsScore(game)} points`),
      ),
      h(
        'article',
        { class: 'sheet sheet--cuts', 'data-surface': board.league },
        h('p', { class: 'sheet__context' }, seasonContext(board.league, board.seasonLabel, board.seasonNote)),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, askLine(board)),
        result
          ? null
          : h(
              'p',
              { class: 'sheet__hint' },
              `One answer. The lower he finished, the more it is worth: 10 points for the leader, up to 100 at the bottom of the board.${board.stat === 'receiving_tds' ? ' Wide receivers and tight ends both count.' : ''}`,
            ),
        result || !stat.explain ? null : h('p', { class: 'sheet__explain' }, stat.explain),
        result
          ? h(
              'div',
              { class: 'reveal', 'data-hit': String(hit) },
              h(
                'p',
                { class: `verdict verdict--${hit ? 'hit' : 'miss'}` },
                h('span', { class: 'verdict__mark' }, mark(hit ? 'check' : 'cross', 3)),
                h('span', { class: 'verdict__text' }, hit ? 'On the board' : 'Not on the board'),
                hit ? h('span', { class: 'verdict__plus' }, `+${cutsPoints(result)}`) : null,
              ),
              h('p', { class: 'reveal__line' }, showName(detailLine(board, names, pickAt, result))),
              boardList(board, pickAt),
              h('p', { class: 'board__key' }, 'Place, player, total, and what naming him was worth.'),
              sourceLine(set.sources[board.source]),
            )
          : h(
              'div',
              { class: 'cuts__answer' },
              guessBox({ id: 'cuts-guess', label: 'Your answer', names, pick: (index) => answerWith(index), none: `No ${LEAGUE_INFO[board.league].name} player by that name in this game.` }),
              h('div', { class: 'again' }, h('button', { class: 'button button--quiet', type: 'button', 'data-pass': true, onclick: () => answerWith(null) }, 'Pass on this one')),
            ),
      ),
      result ? nextButton(last ? 'See your score' : 'Next board', next) : null,
    );
  }

  function finished(): HTMLElement {
    const score = cutsScore(game);
    const lines = game.boards.map((board, at) => {
      const result = cutsResult(game, at) as CutsResult;
      const pick = game.picks[at] as number | null;
      return { board, result, name: pick === null ? null : (set.names[board.league][pick] as string) };
    });
    const text = cutsShareText(
      day,
      lines.map((line) => ({ league: pick.league === 'all' ? LEAGUE_INFO[line.board.league].name : statInfo(line.board.league, line.board.stat).name, place: line.result.kind === 'board' ? line.result.row.place : null })),
      score,
      dailyChallengeUrl(stage.app.pageUrl(), 'cuts', day, pick),
    );
    return h(
      'section',
      { class: 'result result--cuts', 'data-mode': 'cuts', 'data-day': day, 'data-score': score },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('cuts', day, pick),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': 'mixed' },
        score >= CUTS_BEST ? h('div', { class: 'prize' }, icon('trophy', { scale: 4 })) : null,
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__number score__number--small' }, `${score} points`)),
        tierBadge(cutsTier(score)),
        newsBanner(takeNews(day, id)),
        h('p', { class: 'score__line' }, `Out of a possible ${CUTS_BEST}.`),
        h(
          'ul',
          { class: 'recap' },
          ...lines.map((line) =>
            h(
              'li',
              { class: `recap__row recap__row--${line.result.kind === 'board' ? 'hit' : 'miss'}` },
              h('span', { class: 'recap__tag' }, LEAGUE_INFO[line.board.league as League].name),
              h(
                'span',
                { class: 'recap__text' },
                showName(
                  line.result.kind === 'board'
                    ? `${line.name}, ${line.result.row.tied ? 'tied for ' : ''}${ordinal(line.result.row.place)} in ${statInfo(line.board.league, line.board.stat).name}, ${line.board.seasonLabel}`
                    : line.name
                      ? `${line.name}: not in the top 10 for ${statInfo(line.board.league, line.board.stat).name}, ${line.board.seasonLabel}`
                      : `No answer for ${statInfo(line.board.league, line.board.stat).name}, ${line.board.seasonLabel}`,
                ),
              ),
              h('span', { class: 'recap__points' }, `${cutsPoints(line.result)}`),
            ),
          ),
        ),
        shareBox(taggedShare(text, tag)),
      ),
      dailyShelf(day, stage.today, 'cuts'),
    );
  }

  function draw(withFocus: boolean): void {
    if (cutsOver(game)) stage.show(finished(), `Your score, ${title}`, withFocus);
    else stage.show(playing(), title, withFocus);
  }

  // A finished game that was saved before the finish was recorded still counts.
  if (cutsOver(game)) keep();
  draw(focus);

  return {
    onKey(event) {
      if (cutsOver(game) || !game.revealed || !isNextKey(event)) return false;
      next();
      return true;
    },
  };
}
