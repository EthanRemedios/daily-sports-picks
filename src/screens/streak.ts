import { recapLine } from '../copy';
import { h } from '../dom';
import { burst, replay } from '../fx';
import { buildDeck, deckSeed, randomSeed } from '../modes/deck';
import { advanceStreak, answerStreak, clearedDeck, newStreak, streakQuestion, type StreakRun } from '../modes/streak';
import { streakTier } from '../modes/tiers';
import { modeChallengeUrl } from '../router';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { choiceCount, isCorrect } from '../shared/evaluate';
import type { ArcadePool } from '../shared/extras';
import { streakShareText } from '../share';
import { flicker } from '../sprites';
import { lineupLink, shareBox, tierBadge, topBar } from '../views/common';
import { announcement, nextButton, questionSheet, showName } from '../views/round';
import { choiceFromKey, isNextKey, settleReveal, type Screen, type Stage } from './types';

/** The run in progress (or just finished) for each day, kept for this tab only. */
const runs = new Map<string, StreakRun>();
let bestThisVisit = 0;

/**
 * Sudden Death: one question after another until the first miss. The first
 * run of a visit uses the day's deck, the same for everyone; "Play again"
 * reshuffles for practice.
 */
export function openStreak(stage: Stage, pool: ArcadePool, day: string, exclude: ReadonlySet<string>, focus: boolean): Screen {
  const deal = (practice: boolean): StreakRun =>
    newStreak(day, buildDeck(pool.questions, { seed: practice ? randomSeed() : deckSeed(pool.id, 'streak', day), exclude }), practice);
  let run = runs.get(day) ?? deal(false);
  runs.set(day, run);
  const title = `Sudden Death, ${formatDayShort(day)}`;

  function choose(choice: number): void {
    const question = streakQuestion(run);
    if (!question || !answerStreak(run, choice, stage.app.now())) return;
    draw(false);
    stage.announce(announcement(question, choice));
    settleReveal(stage.root);
    const picked = stage.root.querySelector('.choice.is-picked');
    if (isCorrect(question, choice) && picked) burst(picked);
    else replay(stage.root.querySelector('.sheet'), 'is-shaking');
  }

  function next(): void {
    if (!advanceStreak(run, stage.app.now())) return;
    if (run.over) bestThisVisit = Math.max(bestThisVisit, run.streak);
    stage.announce('');
    draw(true);
    window.scrollTo(0, 0);
  }

  function again(): void {
    run = deal(true);
    runs.set(day, run);
    draw(true);
    window.scrollTo(0, 0);
  }

  function playing(): HTMLElement {
    const question = streakQuestion(run)!;
    const state = { revealed: run.revealed, choice: run.choice };
    const ending = run.revealed && (run.missed || run.index + 1 >= run.deck.length);
    return h(
      'section',
      { class: 'round round--streak', 'data-mode': 'streak', 'data-day': day, 'data-question': run.index + 1, 'data-streak': run.streak, 'data-practice': String(run.practice) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), `Sudden Death, ${formatDayCompact(day)}`),
      h(
        'div',
        { class: 'hud' },
        h('p', { class: 'hud__count' }, flicker(2), h('strong', { class: 'hud__number' }, String(run.streak)), ' in a row'),
        h('p', { class: 'hud__note' }, run.practice ? 'Practice run' : 'One miss ends the run'),
      ),
      questionSheet(question, state, pool.sources, choose),
      run.revealed ? nextButton(ending ? 'See your run' : 'Next question', next) : null,
    );
  }

  function finished(): HTMLElement {
    const missedOn = run.missed ? run.deck[run.index] : undefined;
    const text = streakShareText(day, run.streak, modeChallengeUrl(stage.app.pageUrl(), 'streak', day));
    return h(
      'section',
      { class: 'result result--streak', 'data-mode': 'streak', 'data-day': day, 'data-score': run.streak, 'data-practice': String(run.practice) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), `Sudden Death, ${formatDayCompact(day)}`),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': 'mixed' },
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__lead' }, 'You got '), h('span', { class: 'score__number' }, `${run.streak} in a row`)),
        tierBadge(streakTier(run.streak)),
        h(
          'p',
          { class: 'score__line' },
          clearedDeck(run) ? 'You answered every question in the deck.' : missedOn ? showName(`Out on question ${run.index + 1}: ${recapLine(missedOn)}.`) : '',
        ),
        bestThisVisit > run.streak ? h('p', { class: 'note' }, `Your best this visit: ${bestThisVisit}.`) : null,
        run.practice
          ? h('p', { class: 'note' }, 'Practice run, reshuffled. Your first run each visit is the day’s deck, the one everybody gets.')
          : shareBox(text),
        h('div', { class: 'again' }, h('button', { class: 'button button--quiet', type: 'button', 'data-again': true, onclick: again }, 'Play again, reshuffled')),
      ),
    );
  }

  function draw(withFocus: boolean): void {
    if (run.over) stage.show(finished(), `Your run, ${title}`, withFocus);
    else stage.show(playing(), title, withFocus);
  }

  draw(focus);

  return {
    onKey(event) {
      const question = streakQuestion(run);
      if (!question) return false;
      if (!run.revealed) {
        const choice = choiceFromKey(event, question.mechanic, choiceCount(question));
        if (choice === -1) return false;
        choose(choice);
        return true;
      }
      if (isNextKey(event)) {
        next();
        return true;
      }
      return false;
    },
  };
}
