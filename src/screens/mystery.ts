import { record, takeNews } from '../celebrate';
import { h, srOnly } from '../dom';
import { burst, replay } from '../fx';
import { CLUES, MAX_WRONG_GUESSES, START_POINTS, WRONG_GUESS_COST, askClue, clueText, dailyMystery, finalPoints, giveUp, guessPlayer, mysteryRecord, newMystery, pointsLeft, resumeMystery, saveMystery, searchNames, type ClueId, type MysteryGame, type MysterySaved } from '../modes/mystery';
import { mysteryTier } from '../modes/tiers';
import { modeChallengeUrl, modeSearch } from '../router';
import { LEAGUES, LEAGUE_INFO, type League } from '../shared/catalog';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import type { MysteryPlayer, MysterySet } from '../shared/extras';
import { mysteryShareText } from '../share';
import { icon, mark } from '../sprites';
import { onErase, store } from '../store';
import { lineupLink, newsBanner, shareBox, sourceLine, tierBadge, topBar } from '../views/common';
import { showName } from '../views/round';
import type { Screen, Stage } from './types';

const games = new Map<string, MysteryGame>();
onErase(() => games.clear());

/** Choose a league. One mystery player a day in each. */
export function openMysteryPicker(stage: Stage, day: string, focus: boolean): Screen {
  stage.show(
    h(
      'section',
      { class: 'mystery mystery--pick', 'data-mode': 'mystery', 'data-day': day },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), `Mystery Player, ${formatDayCompact(day)}`),
      h(
        'header',
        { class: 'masthead masthead--mode' },
        h('div', { class: 'prize' }, icon('mystery', { scale: 4 })),
        h('h1', { class: 'wordmark wordmark--day', tabindex: -1, 'data-focus': true }, 'Mystery Player'),
        h('p', { class: 'masthead__lede' }, 'Ask questions, then name the player. Every question costs points. One player a day in each league, the same for everyone.'),
      ),
      h(
        'nav',
        { class: 'tiles tiles--three', 'aria-label': 'Leagues' },
        ...LEAGUES.map((league) => {
          // From the record book, so the tile is right on a later visit too.
          const done = store.finished(day, mysteryRecord(league));
          const status = done ? (done.score > 0 ? `${done.score} points` : 'Not solved') : store.state(day, mysteryRecord(league)) ? 'Continue' : 'Play';
          const search = modeSearch('mystery', day === stage.today ? null : day, league);
          return h(
            'a',
            { class: 'tile tile--small', href: search, 'data-nav': search, 'data-surface': league, 'data-league': league },
            h('span', { class: 'tile__name' }, LEAGUE_INFO[league].name),
            h('span', { class: 'tile__sub' }, status),
          );
        }),
      ),
    ),
    'Mystery Player',
    focus,
  );
  return {};
}

/** Name the player. Spend points on questions; a wrong guess costs points too. */
export function openMystery(stage: Stage, set: MysterySet, from: string, league: League, day: string, avoid: ReadonlySet<string>, focus: boolean): Screen {
  const data = set.leagues[league];
  const key = `${league}:${day}`;
  const id = mysteryRecord(league);
  let game = games.get(key) ?? newMystery(league, day, dailyMystery(data, day, from, avoid), false);
  if (!games.has(key)) resumeMystery(game, store.state<MysterySaved>(day, id));
  games.set(key, game);

  /** The day's game is saved move by move, and goes in the record book once it is over. Practice players are not kept. */
  function keep(): void {
    if (game.practice) return;
    store.saveState(day, id, saveMystery(game));
    if (game.status !== 'playing') record(day, id, finalPoints(game), START_POINTS, stage.today);
  }
  const leagueName = LEAGUE_INFO[league].name;
  const title = `Mystery Player, ${leagueName}, ${formatDayShort(day)}`;
  const seen = new Set<string>([game.player.id]);

  function ask(id: ClueId): void {
    if (!askClue(game, id)) return;
    keep();
    draw(false);
    stage.announce(clueText(league, game.player, id));
    stage.root.querySelector<HTMLElement>(`[data-clue-answer="${id}"]`)?.focus({ preventScroll: true });
  }

  function guess(id: string, name: string): void {
    const result = guessPlayer(game, id, name);
    if (result === 'ignored') return;
    if (result === 'repeat') {
      stage.announce(`You already tried ${name}.`);
      return;
    }
    keep();
    draw(result !== 'wrong');
    if (result === 'solved') {
      stage.announce(`Correct. It is ${game.player.name}. ${finalPoints(game)} points.`);
      const answer = stage.root.querySelector('.sheet__subject');
      if (answer) burst(answer, 18);
      window.scrollTo(0, 0);
    } else if (result === 'lost') {
      stage.announce(`Out of guesses. It was ${game.player.name}.`);
      window.scrollTo(0, 0);
    } else {
      stage.announce(`Not ${name}. ${WRONG_GUESS_COST} points off.`);
      replay(stage.root.querySelector('.sheet'), 'is-shaking');
      stage.root.querySelector<HTMLInputElement>('[data-guess]')?.focus({ preventScroll: true });
    }
  }

  function quit(): void {
    giveUp(game);
    keep();
    draw(true);
    stage.announce(`It was ${game.player.name}.`);
    window.scrollTo(0, 0);
  }

  function another(): void {
    const unseen = data.players.filter((player) => !seen.has(player.id));
    const from = unseen.length > 0 ? unseen : data.players;
    const player = from[Math.min(from.length - 1, Math.floor(Math.random() * from.length))] as MysteryPlayer;
    seen.add(player.id);
    game = newMystery(league, day, player, true);
    games.set(key, game);
    draw(true);
    window.scrollTo(0, 0);
  }

  function clueList(all: boolean): HTMLElement {
    return h(
      'ul',
      { class: 'clues' },
      ...CLUES.map((clue) => {
        const open = all || game.asked.includes(clue.id);
        if (!open) {
          return h(
            'li',
            { class: 'clue' },
            h(
              'button',
              { class: 'clue__ask', type: 'button', 'data-clue': clue.id, onclick: () => ask(clue.id) },
              h('span', { class: 'clue__q' }, clue.ask),
              h('span', { class: 'clue__cost' }, h('span', { 'aria-hidden': 'true' }, `−${clue.cost}`), srOnly(`costs ${clue.cost} points`)),
            ),
          );
        }
        return h(
          'li',
          { class: `clue is-open${all && !game.asked.includes(clue.id) ? ' is-unasked' : ''}` },
          h('p', { class: 'clue__q' }, clue.ask),
          h('p', { class: 'clue__a', tabindex: -1, 'data-clue-answer': clue.id }, showName(clueText(league, game.player, clue.id))),
        );
      }),
    );
  }

  function guessBox(): HTMLElement {
    const list = h('ul', { class: 'suggest', id: 'mystery-suggestions' });
    const input = h('input', {
      class: 'guess__input',
      type: 'text',
      id: 'mystery-guess',
      'data-guess': true,
      autocomplete: 'off',
      autocapitalize: 'words',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'search',
      placeholder: 'Type a name',
      'aria-controls': 'mystery-suggestions',
    });
    const fill = (): void => {
      const matches = searchNames(data.names, input.value);
      list.replaceChildren(
        ...matches.map((entry) =>
          h(
            'li',
            {},
            h(
              'button',
              { class: 'suggest__name', type: 'button', 'data-suggest': entry.id, ...(game.wrong.includes(entry.name) ? { disabled: true } : {}), onclick: () => guess(entry.id, entry.name) },
              showName(entry.name),
            ),
          ),
        ),
      );
      list.classList.toggle('is-empty', matches.length === 0 && input.value.trim().length >= 2);
    };
    input.addEventListener('input', fill);
    input.addEventListener('keydown', (event) => {
      const open = [...list.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const first = open[0];
      if (!first || (event.key !== 'Enter' && event.key !== 'ArrowDown')) return;
      event.preventDefault();
      // A guess costs points, so Enter only guesses when one name is left. With several, it moves to the list.
      if (event.key === 'Enter' && open.length === 1) first.click();
      else first.focus();
    });
    return h(
      'div',
      { class: 'guess' },
      h('label', { class: 'guess__label', for: 'mystery-guess' }, 'Your guess'),
      input,
      list,
      h('p', { class: 'guess__none' }, 'No player by that name in this game.'),
    );
  }

  function playing(): HTMLElement {
    const points = pointsLeft(game);
    const left = MAX_WRONG_GUESSES - game.wrong.length;
    return h(
      'section',
      { class: 'mystery', 'data-mode': 'mystery', 'data-league': league, 'data-day': day, 'data-status': game.status, 'data-points': points, 'data-practice': String(game.practice) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), `Mystery Player, ${leagueName}`),
      h(
        'div',
        { class: 'hud' },
        h('p', { class: 'hud__count' }, icon('star', { scale: 2 }), h('strong', { class: 'hud__number' }, String(points)), ' points'),
        h('p', { class: 'hud__note' }, left === 1 ? '1 wrong guess left' : `${left} wrong guesses left`),
      ),
      h(
        'article',
        { class: 'sheet sheet--mystery', 'data-surface': league },
        h('p', { class: 'sheet__context' }, game.practice ? 'Practice player' : `Player of the day, ${formatDayCompact(day)}`),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, `Who is this ${leagueName} player?`),
        h('p', { class: 'sheet__hint' }, 'Ask a question to spend points, or guess whenever you like.'),
        clueList(false),
        guessBox(),
        game.wrong.length > 0
          ? h('ul', { class: 'misses', 'aria-label': 'Wrong guesses' }, ...game.wrong.map((name) => h('li', {}, mark('cross', 2), showName(name))))
          : null,
        h('div', { class: 'again' }, h('button', { class: 'button button--quiet', type: 'button', 'data-giveup': true, onclick: quit }, 'Give up and see who it is')),
      ),
    );
  }

  function finished(): HTMLElement {
    const solved = game.status === 'solved';
    const points = finalPoints(game);
    const text = mysteryShareText(day, leagueName, solved, points, game.asked.length, modeChallengeUrl(stage.app.pageUrl(), 'mystery', day, league));
    const others = LEAGUES.filter((other) => other !== league);
    return h(
      'section',
      { class: 'result result--mystery', 'data-mode': 'mystery', 'data-league': league, 'data-day': day, 'data-status': game.status, 'data-score': points, 'data-practice': String(game.practice) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), `Mystery Player, ${leagueName}`),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': league },
        h('p', { class: `verdict verdict--${solved ? 'hit' : 'miss'}` }, h('span', { class: 'verdict__mark' }, mark(solved ? 'check' : 'cross', 3)), h('span', { class: 'verdict__text' }, solved ? 'You got him' : 'Not this time')),
        h('p', { class: 'sheet__subject', 'data-answer': true }, showName(game.player.name)),
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__number score__number--small' }, points === 1 ? '1 point' : `${points} points`)),
        tierBadge(mysteryTier(points)),
        game.practice ? null : newsBanner(takeNews(day, id)),
        h('p', { class: 'score__line' }, `${game.asked.length} of ${CLUES.length} questions asked, ${game.wrong.length} wrong ${game.wrong.length === 1 ? 'guess' : 'guesses'}.`),
        clueList(true),
        sourceLine(set.sources[game.player.source]),
        game.practice ? h('p', { class: 'note' }, 'Practice player. The day’s player is the one everybody gets.') : shareBox(text),
        h('div', { class: 'again' }, h('button', { class: 'button button--quiet', type: 'button', 'data-again': true, onclick: another }, 'Try another player, for practice')),
      ),
      h('h2', { class: 'subhead' }, 'Today in the other leagues'),
      h(
        'nav',
        { class: 'tiles tiles--small tiles--two', 'aria-label': 'Other leagues' },
        ...others.map((other) => {
          const search = modeSearch('mystery', day === stage.today ? null : day, other);
          const done = store.finished(day, mysteryRecord(other));
          const status = done ? (done.score > 0 ? `${done.score} points` : 'Not solved') : store.state(day, mysteryRecord(other)) ? 'Continue' : 'Play';
          return h('a', { class: 'tile tile--small', href: search, 'data-nav': search, 'data-surface': other, 'data-league': other }, h('span', { class: 'tile__name' }, LEAGUE_INFO[other].name), h('span', { class: 'tile__sub' }, status));
        }),
      ),
    );
  }

  function draw(withFocus: boolean): void {
    if (game.status === 'playing') stage.show(playing(), title, withFocus);
    else stage.show(finished(), `Result, ${title}`, withFocus);
  }

  if (game.status !== 'playing') keep();
  draw(focus);
  return {};
}
