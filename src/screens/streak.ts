import { record, takeNews } from '../celebrate';
import { recapLine } from '../copy';
import { h } from '../dom';
import { burst, replay } from '../fx';
import { buildDeck, deckSeed, randomSeed } from '../modes/deck';
import { advanceStreak, answerStreak, clearedDeck, newStreak, resumeStreak, streakQuestion, type StreakRun } from '../modes/streak';
import { streakTier } from '../modes/tiers';
import { modeChallengeUrl } from '../router';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { choiceCount, isCorrect } from '../shared/evaluate';
import type { ArcadePool } from '../shared/extras';
import { streakShareText } from '../share';
import { flicker } from '../sprites';
import { onErase, store } from '../store';
import { lineupLink, newsBanner, shareBox, tierBadge, topBar } from '../views/common';
import { announcement, nextButton, questionSheet, showName } from '../views/round';
import { choiceFromKey, isNextKey, settleReveal, type Screen, type Stage } from './types';

/** The run on screen for each day. The day's own run is also saved, answer by answer. */
const runs = new Map<string, StreakRun>();
onErase(() => runs.clear());

/** What is kept of the day's run between visits. */
interface StreakSaved {
  answers: number[];
}

/**
 * Sudden Death: one question after another until the first miss. The first
 * run of a day uses that day's deck, the same for everyone, and it is the one
 * that goes in the record book; "Play again" reshuffles for practice.
 */
export function openStreak(stage: Stage, pool: ArcadePool, day: string, exclude: ReadonlySet<string>, focus: boolean): Screen {
  const deal = (practice: boolean): StreakRun =>
    newStreak(day, buildDeck(pool.questions, { seed: practice ? randomSeed() : deckSeed(pool.id, 'streak', day), exclude }), practice);
  let run = runs.get(day) ?? deal(false);
  if (!runs.has(day)) resumeStreak(run, store.state<StreakSaved>(day, 'streak')?.answers ?? []);
  runs.set(day, run);
  const title = `Sudden Death, ${formatDayShort(day)}`;
  /** True when a practice run has just beaten the best on record. */
  let practiceBest = false;

  /** Put a finished run in the books: the day's run counts once, a practice run can still set a best. */
  function settle(): void {
    if (!run.over) return;
    if (run.practice) {
      const earlier = store.totals('streak')?.best ?? 0;
      practiceBest = store.best('streak', run.streak) && earlier > 0;
    } else {
      record(day, 'streak', run.streak, run.deck.length, stage.today);
    }
  }

  function choose(choice: number): void {
    const question = streakQuestion(run);
    if (!question || !answerStreak(run, choice, stage.app.now())) return;
    if (!run.practice) store.saveState(day, 'streak', { answers: [...run.answers] } satisfies StreakSaved);
    draw(false);
    stage.announce(announcement(question, choice));
    settleReveal(stage.root);
    const picked = stage.root.querySelector('.choice.is-picked');
    if (isCorrect(question, choice) && picked) burst(picked);
    else replay(stage.root.querySelector('.sheet'), 'is-shaking');
  }

  function next(): void {
    if (!advanceStreak(run, stage.app.now())) return;
    settle();
    stage.announce('');
    draw(true);
    window.scrollTo(0, 0);
  }

  function again(): void {
    run = deal(true);
    runs.set(day, run);
    practiceBest = false;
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
        h('p', { class: 'hud__count' }, flicker(2), h('strong', { class: `hud__number${run.revealed && !run.missed ? ' is-new' : ''}` }, String(run.streak)), ' in a row'),
        h('p', { class: 'hud__note' }, run.practice ? 'Practice run' : 'One miss ends the run'),
      ),
      questionSheet(question, state, pool.sources, choose),
      run.revealed ? nextButton(ending ? 'See your run' : 'Next question', next) : null,
    );
  }

  function finished(): HTMLElement {
    const missedOn = run.missed ? run.deck[run.index] : undefined;
    const text = streakShareText(day, run.streak, modeChallengeUrl(stage.app.pageUrl(), 'streak', day));
    const best = store.totals('streak')?.best ?? 0;
    const news = run.practice ? (practiceBest ? { streak: null, best: true } : null) : takeNews(day, 'streak');
    return h(
      'section',
      { class: 'result result--streak', 'data-mode': 'streak', 'data-day': day, 'data-score': run.streak, 'data-practice': String(run.practice) },
      topBar(lineupLink(day, stage.today, 'Lineup', 'back'), `Sudden Death, ${formatDayCompact(day)}`),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': 'mixed' },
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__lead' }, 'You got '), h('span', { class: 'score__number' }, `${run.streak} in a row`)),
        tierBadge(streakTier(run.streak)),
        newsBanner(news),
        h(
          'p',
          { class: 'score__line' },
          clearedDeck(run) ? 'You answered every question in the deck.' : missedOn ? showName(`Out on question ${run.index + 1}: ${recapLine(missedOn)}.`) : '',
        ),
        best > run.streak ? h('p', { class: 'note', 'data-best': best }, `Your best run: ${best} in a row.`) : null,
        run.practice
          ? h('p', { class: 'note' }, 'Practice run, reshuffled. Your first run each day is the day’s deck, the one everybody gets.')
          : shareBox(text),
        h('div', { class: 'again' }, h('button', { class: 'button button--quiet', type: 'button', 'data-again': true, onclick: again }, 'Play again, reshuffled')),
      ),
    );
  }

  function draw(withFocus: boolean): void {
    if (run.over) stage.show(finished(), `Your run, ${title}`, withFocus);
    else stage.show(playing(), title, withFocus);
  }

  settle();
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
