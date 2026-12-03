import { record, takeNews } from '../celebrate';
import { h } from '../dom';
import { burst, replay } from '../fx';
import { rareTier } from '../modes/tiers';
import { dailyChallengeUrl } from '../router';
import { LEAGUE_INFO } from '../shared/catalog';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { dayOffset } from '../shared/games';
import { pickTag, pickedId, type Pick } from '../shared/picks';
import {
  RARE_BEST,
  RARE_SECONDS,
  RARITY,
  guessRare,
  newRare,
  rareCurrent,
  rareOver,
  rarePoints,
  rareScore,
  saveRare,
  startPrompt,
  timeLeft,
  timeUp,
  type RareGame,
  type RarePrompt,
  type RareSaved,
  type RareSet,
} from '../shared/rare';
import { rareShareText, taggedShare } from '../share';
import { mark } from '../sprites';
import { store } from '../store';
import { lineupLink, newsBanner, shareBox, tierBadge, topBar } from '../views/common';
import { dailyShelf } from '../views/daily';
import { guessBox } from '../views/guess';
import { pickBar } from '../views/pick';
import { showName } from '../views/round';
import { isNextKey, type Screen, type Stage } from './types';

export function rareDay(set: RareSet, day: string, from: string): RarePrompt[] {
  return set.days[dayOffset(day, from, set.days.length)] as RarePrompt[];
}

/** Seven open questions. Any right answer scores; the rarer it is, the more. */
export function openRare(stage: Stage, set: RareSet, from: string, day: string, pick: Pick, focus: boolean): Screen {
  const id = pickedId('rare', pick);
  const tag = pickTag(pick);
  const prompts = rareDay(set, day, from);
  const game: RareGame = newRare(day, prompts, store.state<RareSaved>(day, id));
  const title = `Rare Finds${tag ? ` (${tag})` : ''}, ${formatDayShort(day)}`;
  const where = `Rare Finds${tag ? ` · ${tag}` : ''}, ${formatDayCompact(day)}`;
  /** The prompt whose answer is on screen, between prompts. */
  let showing: number | null = null;
  let message = '';
  let timer = 0;
  const now = (): number => stage.app.now();

  function keep(): void {
    store.saveState(day, id, saveRare(game));
    if (rareOver(game)) record(day, id, rareScore(game), RARE_BEST, stage.today);
  }

  function names(prompt: RarePrompt): string[] {
    return set.names[prompt.league] ?? [];
  }

  function stopClock(): void {
    window.clearInterval(timer);
    timer = 0;
  }

  function tick(): void {
    if (timeUp(game, now())) {
      stopClock();
      showing = game.answers.length - 1;
      keep();
      draw(true);
      stage.announce('Time is up.');
      return;
    }
    const left = Math.ceil(timeLeft(game, now()) / 1000);
    const clock = stage.root.querySelector<HTMLElement>('.rare-clock__time');
    if (clock && clock.textContent !== String(left)) {
      clock.textContent = String(left);
      stage.root.querySelector('.rare-clock')?.classList.toggle('is-low', left <= 5);
      stage.root.querySelector<HTMLElement>('.rare-clock__bar')?.style.setProperty('--left', String(timeLeft(game, now()) / (RARE_SECONDS * 1000)));
    }
  }

  function begin(): void {
    showing = null;
    startPrompt(game, now());
    keep();
    draw(true);
    stage.root.querySelector<HTMLInputElement>('[data-guess]')?.focus({ preventScroll: true });
    stopClock();
    timer = window.setInterval(tick, 250);
  }

  function answer(index: number): void {
    const prompt = rareCurrent(game);
    if (!prompt) return;
    const result = guessRare(game, index, now());
    if (result.kind === 'late') {
      tick();
      return;
    }
    if (result.kind === 'repeat') return;
    if (result.kind === 'wrong') {
      message = `${showName(names(prompt)[index] ?? '')} is not on the list. Keep going.`;
      keep();
      const status = stage.root.querySelector('.plate__status');
      if (status) status.textContent = message;
      stage.announce(message);
      replay(stage.root.querySelector('.sheet'), 'is-shaking');
      const input = stage.root.querySelector<HTMLInputElement>('[data-guess]');
      if (input) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
        input.focus({ preventScroll: true });
      }
      return;
    }
    if (result.kind !== 'right') return;
    stopClock();
    showing = game.answers.length - 1;
    message = '';
    keep();
    draw(true);
    stage.announce(`${RARITY[result.rarity].name}. ${RARITY[result.rarity].points} points.`);
    const badge = stage.root.querySelector('.rarity');
    if (badge) burst(badge, 6 + result.rarity * 6);
  }

  function next(): void {
    if (showing === null) return;
    if (rareOver(game)) {
      showing = null;
      draw(true);
      return;
    }
    begin();
  }

  function hud(): HTMLElement {
    return h(
      'div',
      { class: 'hud' },
      h('p', { class: 'hud__count' }, 'Prompt ', h('strong', { class: 'hud__number' }, String(Math.min(game.answers.length + (showing === null ? 1 : 0), prompts.length))), ` of ${prompts.length}`),
      h('p', { class: 'hud__note' }, `${rareScore(game)} points`),
    );
  }

  /** Before a prompt's clock starts: what it is, and a button to start. */
  function ready(): HTMLElement {
    const at = game.answers.length;
    return h(
      'section',
      { class: 'rare', 'data-mode': 'rare', 'data-day': day, 'data-prompt': at + 1, 'data-phase': 'ready' },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('rare', day, pick),
      hud(),
      h(
        'article',
        { class: 'sheet sheet--rare', 'data-surface': 'mixed' },
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, at === 0 ? 'Go deep' : `Prompt ${at + 1}`),
        at === 0
          ? h(
              'p',
              { class: 'sheet__hint' },
              `Seven prompts, ${RARE_SECONDS} seconds each. Name any player who fits. Any right answer scores, and the less obvious it is, the more: `,
              ...RARITY.map((tier, i) => h('span', { class: `rarity-chip rarity-chip--${i}` }, `${tier.name} ${tier.points}`)),
            )
          : null,
        h('button', { class: 'button button--primary', type: 'button', 'data-begin': true, onclick: begin }, at === 0 ? 'Start the clock' : 'Next prompt'),
      ),
    );
  }

  function asking(prompt: RarePrompt): HTMLElement {
    const left = timeLeft(game, now());
    const list = names(prompt);
    const bar = h('span', { class: 'rare-clock__bar' });
    // Set through the CSSOM so a strict style policy allows it.
    bar.style.setProperty('--left', String(left / (RARE_SECONDS * 1000)));
    return h(
      'section',
      { class: 'rare', 'data-mode': 'rare', 'data-day': day, 'data-prompt': game.answers.length + 1, 'data-phase': 'asking' },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      hud(),
      h(
        'article',
        { class: 'sheet sheet--rare', 'data-surface': prompt.league },
        h(
          'div',
          { class: `rare-clock${left <= 5000 ? ' is-low' : ''}`, role: 'timer', 'aria-label': 'Seconds left' },
          h('span', { class: 'rare-clock__time' }, String(Math.ceil(left / 1000))),
          h('span', { class: 'rare-clock__track', 'aria-hidden': 'true' }, bar),
        ),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, prompt.text),
        h('p', { class: 'plate__status', role: 'status' }, message),
        guessBox({ id: 'rare-guess', label: 'Your answer', names: list, taken: (name) => game.tried.some((index) => list[index] === name), pick: (index) => answer(index), none: `No ${LEAGUE_INFO[prompt.league].name} player by that name in this game.` }),
      ),
    );
  }

  /** After a prompt: what you gave and how rare it was, and the answers you could have given. */
  function reveal(at: number): HTMLElement {
    const prompt = prompts[at] as RarePrompt;
    const given = game.answers[at];
    const list = names(prompt);
    const rarest = [...prompt.answers].filter(([, rarity]) => rarity === 3).slice(0, 3);
    const common = prompt.answers.slice(0, 3);
    const hit = given?.rarity !== null && given?.rarity !== undefined;
    return h(
      'section',
      { class: 'rare', 'data-mode': 'rare', 'data-day': day, 'data-prompt': at + 1, 'data-phase': 'reveal' },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      hud(),
      h(
        'article',
        { class: 'sheet sheet--rare', 'data-surface': prompt.league },
        h('p', { class: 'sheet__context' }, prompt.text),
        h('p', { class: `verdict verdict--${hit ? 'hit' : 'miss'}` }, h('span', { class: 'verdict__mark' }, mark(hit ? 'check' : 'cross', 3)), h('span', { class: 'verdict__text' }, hit ? showName(list[given!.name as number] ?? '') : 'Time ran out')),
        hit ? h('p', { class: `rarity rarity--${given!.rarity}`, tabindex: -1, 'data-focus': true }, `${RARITY[given!.rarity as 0].name} · +${rarePoints(given)}`) : h('p', { class: 'rarity rarity--none', tabindex: -1, 'data-focus': true }, 'No points'),
        h('p', { class: 'reveal__line' }, `${prompt.answers.length} right answers. Most common: ${common.map(([index]) => showName(list[index] ?? '')).join(', ')}.`),
        rarest.length > 0 ? h('p', { class: 'reveal__line' }, `Deep cuts: ${rarest.map(([index]) => showName(list[index] ?? '')).join(', ')}.`) : null,
        h('button', { class: 'button button--primary', type: 'button', 'data-next': true, onclick: next }, rareOver(game) ? 'See your score' : 'Next prompt'),
      ),
    );
  }

  function finished(): HTMLElement {
    const score = rareScore(game);
    const text = rareShareText(day, game.answers.map((entry) => entry.rarity), score, dailyChallengeUrl(stage.app.pageUrl(), 'rare', day, pick));
    return h(
      'section',
      { class: 'result result--rare', 'data-mode': 'rare', 'data-day': day, 'data-score': score },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), where),
      pickBar('rare', day, pick),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': 'mixed' },
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__number' }, `${score}`), h('span', { class: 'score__line' }, ` of ${RARE_BEST} points`)),
        tierBadge(rareTier(score)),
        newsBanner(takeNews(day, id)),
        h(
          'ol',
          { class: 'recap' },
          ...prompts.map((prompt, i) => {
            const given = game.answers[i];
            const list = names(prompt);
            return h(
              'li',
              { class: `recap__row recap__row--${given?.rarity ?? 'none'}` },
              h('span', { class: 'recap__ask' }, prompt.text),
              h('span', { class: 'recap__answer' }, given?.name === null || given?.name === undefined ? 'No answer' : `${showName(list[given.name] ?? '')} · ${RARITY[given.rarity as 0].name} +${rarePoints(given)}`),
            );
          }),
        ),
        shareBox(taggedShare(text, tag)),
      ),
      dailyShelf(day, stage.today, 'rare'),
    );
  }

  function draw(withFocus: boolean): void {
    if (rareOver(game) && showing === null) {
      stage.show(finished(), `Result, ${title}`, withFocus);
      return;
    }
    if (showing !== null) {
      stage.show(reveal(showing), title, withFocus);
      return;
    }
    const prompt = rareCurrent(game) as RarePrompt;
    stage.show(game.startedAt === null ? ready() : asking(prompt), title, withFocus);
  }

  // Coming back to a prompt whose clock was running: the clock kept going.
  if (!rareOver(game) && game.startedAt !== null) {
    if (timeUp(game, now())) {
      showing = game.answers.length - 1;
      keep();
    } else timer = window.setInterval(tick, 250);
  }
  if (rareOver(game)) keep();
  draw(focus);

  return {
    onKey(event) {
      if (showing !== null && (event.key === 'Enter' || isNextKey(event))) {
        if (event.target instanceof HTMLButtonElement) return false;
        next();
        return true;
      }
      return false;
    },
    dispose: stopClock,
  };
}
