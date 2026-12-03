import { record, takeNews } from '../celebrate';
import { h, srOnly } from '../dom';
import { burst, replay } from '../fx';
import { dayShown } from '../modes/daily';
import { clueText } from '../modes/mystery';
import { NAMEPLATE_GUESSES, cluesOpen, guessPlate, keyMarks, markGuess, nameplateEntry, newNameplate, plateOver, plateScore, plateSolved, plateTier, saveNameplate, type LetterMark, type NameplateSaved, type PlateClue } from '../modes/nameplate';
import { dailyChallengeUrl } from '../router';
import { LEAGUE_INFO } from '../shared/catalog';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { nameWords, type NameplateSet } from '../shared/games';
import { nameplateShareText, taggedShare } from '../share';
import { pickTag, pickedId, type Pick } from '../shared/picks';
import { pickBar } from '../views/pick';
import { icon, mark } from '../sprites';
import { store } from '../store';
import { lineupLink, newsBanner, shareBox, sourceLine, tierBadge, topBar } from '../views/common';
import { dailyShelf } from '../views/daily';
import { showName } from '../views/round';
import type { Screen, Stage } from './types';

const KEY_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

const MARK_WORDS: Record<LetterMark, string> = { place: 'right place', name: 'in the name, wrong place', none: 'not in the name' };

const CLUE_ASK: Record<PlateClue, string> = { position: 'Position', era: 'Years', teams: 'Teams', best: 'Best season', first: 'First name' };

/** Spell the surname on the back of the jersey. */
export function openNameplate(stage: Stage, set: NameplateSet, from: string, day: string, pick: Pick, focus: boolean): Screen {
  // Nothing else on the site is tied to a day's puzzles any more, so nothing has to step aside.
  const shown = dayShown(null);
  /** Results and progress are kept per pick: each pick is its own puzzle. */
  const id = pickedId('nameplate', pick);
  const tag = pickTag(pick);
  const entry = nameplateEntry(set, day, from, shown);
  const game = newNameplate(day, entry, store.state<NameplateSaved>(day, id));
  const league = LEAGUE_INFO[entry.league].name;
  const length = entry.answer.length;
  const title = `Nameplate${tag ? ` (${tag})` : ''}, ${formatDayShort(day)}`;
  const where = `Nameplate${tag ? ` · ${tag}` : ''}, ${formatDayCompact(day)}`;
  let typed = '';
  let message = '';
  /** The row played by the latest guess, so only its tiles turn over. */
  let fresh = -1;

  function keep(): void {
    store.saveState(day, id, saveNameplate(game));
    if (plateOver(game)) record(day, id, plateScore(game), NAMEPLATE_GUESSES, stage.today);
  }

  function clue(id: PlateClue): string {
    if (id === 'first') return `His first name is ${nameWords(entry.name)[0] ?? ''}.`;
    return clueText(entry.league, entry, id);
  }

  /** Show what has been typed without rebuilding the board, so earlier rows and the keys stay still. */
  function paintTyped(added: boolean): void {
    const tiles = stage.root.querySelectorAll<HTMLElement>('.plate__row.is-current .plate__tile');
    tiles.forEach((tile, i) => {
      const letter = typed[i] ?? '';
      tile.className = `plate__tile plate__tile--${letter ? 'typed' : 'empty'}${added && i === typed.length - 1 ? ' is-new' : ''}`;
      const face = tile.firstElementChild;
      if (face) face.textContent = letter;
    });
    const status = stage.root.querySelector('.plate__status');
    if (status) status.textContent = message;
  }

  function type(letter: string): void {
    if (plateOver(game) || typed.length >= length) return;
    typed += letter;
    message = '';
    paintTyped(true);
  }

  function erase(): void {
    if (plateOver(game) || typed.length === 0) return;
    typed = typed.slice(0, -1);
    message = '';
    paintTyped(false);
  }

  function enter(): void {
    if (plateOver(game)) return;
    const guess = typed;
    const result = guessPlate(game, guess);
    if (result === 'ignored') return;
    if (result === 'short' || result === 'letters') {
      message = `The name has ${length} letters.`;
      stage.announce(message);
      draw(false);
      replay(stage.root.querySelector('.plate__row.is-current'), 'is-shaking');
      return;
    }
    if (result === 'repeat') {
      message = `You already tried ${guess}.`;
      stage.announce(message);
      draw(false);
      return;
    }
    typed = '';
    keep();
    fresh = game.guesses.length - 1;
    const marks = markGuess(entry.answer, guess);
    const spoken = guess
      .split('')
      .map((letter, i) => `${letter}, ${MARK_WORDS[marks[i] as LetterMark]}`)
      .join('. ');
    if (result === 'solved') {
      message = '';
      draw(true);
      stage.announce(`Correct. It is ${entry.name}.`);
      window.scrollTo(0, 0);
      const answer = stage.root.querySelector('.sheet__subject');
      if (answer) burst(answer, 20);
      return;
    }
    if (result === 'lost') {
      message = '';
      draw(true);
      stage.announce(`Out of guesses. It was ${entry.name}.`);
      window.scrollTo(0, 0);
      return;
    }
    const opened = cluesOpen(game).at(-1);
    message = opened ? `Clue: ${clue(opened)}` : '';
    draw(false);
    stage.announce(`${spoken}. ${message}`);
  }

  function rows(): HTMLElement {
    const over = plateOver(game);
    const out: HTMLElement[] = [];
    for (let row = 0; row < NAMEPLATE_GUESSES; row += 1) {
      const guess = game.guesses[row];
      const current = !over && row === game.guesses.length;
      const marks = guess ? markGuess(entry.answer, guess) : [];
      const letters = guess ?? (current ? typed : '');
      const line = h(
        'li',
        { class: `plate__row${current ? ' is-current' : ''}${guess ? ' is-played' : ''}${row === fresh ? ' is-fresh' : ''}${guess && over && guess === entry.answer ? ' is-answer' : ''}`, 'data-row': row + 1 },
        ...Array.from({ length }, (_, i) => {
          const letter = letters[i] ?? '';
          const state = guess ? (marks[i] as LetterMark) : letter ? 'typed' : 'empty';
          return h('span', { class: `plate__tile plate__tile--${state}`, ...(guess ? { 'data-mark': state } : {}) }, h('span', { 'aria-hidden': 'true' }, letter), guess ? srOnly(`${letter}, ${MARK_WORDS[state as LetterMark]}`) : null);
        }),
      );
      out.push(line);
    }
    const list = h('ol', { class: 'plate', 'aria-label': `Guesses: ${game.guesses.length} of ${NAMEPLATE_GUESSES} used` }, ...out);
    // Set through the CSSOM so a strict style policy allows it.
    list.style.setProperty('--letters', String(length));
    return list;
  }

  function keyboard(): HTMLElement {
    const marks = keyMarks(game);
    const key = (letter: string): HTMLElement => {
      const state = marks.get(letter);
      return h('button', { class: `key${state ? ` key--${state}` : ''}`, type: 'button', 'data-key': letter, onclick: () => type(letter) }, letter, state ? srOnly(`, ${MARK_WORDS[state]}`) : null);
    };
    return h(
      'div',
      { class: 'keyboard', role: 'group', 'aria-label': 'Letters' },
      ...KEY_ROWS.map((row, i) =>
        h(
          'div',
          { class: 'keyboard__row' },
          i === 2 ? h('button', { class: 'key key--wide', type: 'button', 'data-key': 'enter', onclick: enter }, 'Enter') : null,
          ...row.split('').map(key),
          i === 2 ? h('button', { class: 'key key--wide', type: 'button', 'data-key': 'back', 'aria-label': 'Delete the last letter', onclick: erase }, 'Del') : null,
        ),
      ),
    );
  }

  function clueList(all: boolean): HTMLElement | null {
    const open = all ? (['position', 'era', 'teams', 'best'] as PlateClue[]) : cluesOpen(game);
    if (open.length === 0) return null;
    return h('ul', { class: 'clues clues--plate' }, ...open.map((id) => h('li', { class: 'clue is-open' }, h('p', { class: 'clue__q' }, CLUE_ASK[id]), h('p', { class: 'clue__a' }, showName(clue(id))))));
  }

  function playing(): HTMLElement {
    const used = game.guesses.length;
    return h(
      'section',
      { class: 'nameplate', 'data-mode': 'nameplate', 'data-day': day, 'data-league': entry.league, 'data-letters': length, 'data-guesses': used },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('nameplate', day, pick),
      h('div', { class: 'hud' }, h('p', { class: 'hud__count' }, icon('jersey', { scale: 2 }), 'Guess ', h('strong', { class: 'hud__number' }, String(used + 1)), ` of ${NAMEPLATE_GUESSES}`), h('p', { class: 'hud__note' }, `${length} letters`)),
      h(
        'article',
        { class: 'sheet sheet--plate', 'data-surface': entry.league },
        h('p', { class: 'sheet__context' }, `${league} player, ${length}-letter surname`),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, 'Whose nameplate is this?'),
        used === 0 ? h('p', { class: 'sheet__hint' }, 'Spell the surname. After each guess the letters are marked, and every miss opens a clue.') : null,
        rows(),
        h('p', { class: 'plate__status', role: 'status' }, message),
        clueList(false),
        keyboard(),
        used === 0
          ? h(
              'ul',
              { class: 'legend' },
              h('li', {}, h('span', { class: 'plate__tile plate__tile--place legend__tile', 'aria-hidden': 'true' }, 'A'), 'Right letter, right place'),
              h('li', {}, h('span', { class: 'plate__tile plate__tile--name legend__tile', 'aria-hidden': 'true' }, 'B'), 'In the name, wrong place'),
              h('li', {}, h('span', { class: 'plate__tile plate__tile--none legend__tile', 'aria-hidden': 'true' }, 'C'), 'Not in the name'),
            )
          : null,
      ),
      h('p', { class: 'keys' }, 'Keyboard: type letters, Enter to guess, Backspace to delete.'),
    );
  }

  function finished(): HTMLElement {
    const solved = plateSolved(game);
    const text = nameplateShareText(
      day,
      game.guesses.map((guess) => markGuess(entry.answer, guess)),
      solved,
      NAMEPLATE_GUESSES,
      dailyChallengeUrl(stage.app.pageUrl(), 'nameplate', day, pick),
    );
    return h(
      'section',
      { class: 'result result--nameplate', 'data-mode': 'nameplate', 'data-day': day, 'data-league': entry.league, 'data-solved': String(solved), 'data-score': plateScore(game) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('nameplate', day, pick),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': entry.league },
        h('p', { class: `verdict verdict--${solved ? 'hit' : 'miss'}` }, h('span', { class: 'verdict__mark' }, mark(solved ? 'check' : 'cross', 3)), h('span', { class: 'verdict__text' }, solved ? 'You got him' : 'Not this time')),
        h('p', { class: 'sheet__subject', 'data-answer': true }, showName(entry.name)),
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__number score__number--small' }, solved ? (game.guesses.length === 1 ? 'First guess' : `${game.guesses.length} guesses`) : 'Out of guesses')),
        tierBadge(plateTier(game)),
        newsBanner(takeNews(day, id), { bestText: 'Your fewest guesses yet' }),
        rows(),
        clueList(true),
        sourceLine(set.sources[entry.source]),
        shareBox(taggedShare(text, tag)),
      ),
      dailyShelf(day, stage.today, 'nameplate'),
    );
  }

  function draw(withFocus: boolean): void {
    if (plateOver(game)) stage.show(finished(), `Result, ${title}`, withFocus);
    else stage.show(playing(), title, withFocus);
    // Tiles turn over once.
    fresh = -1;
  }

  if (plateOver(game)) keep();
  draw(focus);

  return {
    onKey(event) {
      if (plateOver(game)) return false;
      // Keys pressed while an on-screen button has focus still belong to the game, except the ones that press it.
      if (event.key === 'Enter') {
        if (event.target instanceof HTMLButtonElement) return false;
        enter();
        return true;
      }
      if (event.key === 'Backspace') {
        erase();
        return true;
      }
      if (/^[a-zA-Z]$/.test(event.key)) {
        type(event.key.toUpperCase());
        return true;
      }
      return false;
    },
  };
}
