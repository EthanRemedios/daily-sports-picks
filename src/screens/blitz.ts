import { record, takeNews } from '../celebrate';
import { askLine, contextLine, revealLines } from '../copy';
import { h, srOnly } from '../dom';
import { burst, replay } from '../fx';
import { BLITZ_DEFAULT_SECONDS, BLITZ_SECONDS, answerBlitz, blitzQuestion, newBlitz, showingAnswer, startBlitz, tickBlitz, timeLeft, type BlitzRun } from '../modes/blitz';
import { buildDeck, deckSeed, randomSeed } from '../modes/deck';
import { blitzTier } from '../modes/tiers';
import { modeChallengeUrl } from '../router';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { choiceCount } from '../shared/evaluate';
import type { ArcadePool } from '../shared/extras';
import { blitzShareText } from '../share';
import { icon, mark } from '../sprites';
import { onErase, store } from '../store';
import { lineupLink, newsBanner, shareBox, sourceLine, tierBadge, topBar } from '../views/common';
import { questionSheet, showName } from '../views/round';
import { choiceFromKey, type Screen, type Stage } from './types';

const runs = new Map<string, BlitzRun>();
onErase(() => runs.clear());
let seconds: number = BLITZ_DEFAULT_SECONDS;
/** How often the clock is redrawn. */
const TICK_MS = 100;

/** The id a clock length's best is kept under. */
export function blitzRecord(clock: number): string {
  return `blitz:${clock}`;
}

/**
 * Blitz: as many right answers as the clock allows. The first run of a day
 * uses that day's deck and goes in the record book; "Play again" reshuffles
 * for practice.
 */
export function openBlitz(stage: Stage, pool: ArcadePool, day: string, exclude: ReadonlySet<string>, focus: boolean): Screen {
  const deal = (practice: boolean): BlitzRun =>
    newBlitz(day, buildDeck(pool.questions, { seed: practice ? randomSeed() : deckSeed(pool.id, 'blitz', day), exclude, twoChoiceOnly: true }), practice, seconds);
  // Once the day's run is on the books, every later run is practice.
  let run = runs.get(day) ?? deal(store.finished(day, 'blitz') !== null);
  runs.set(day, run);
  const title = `Blitz, ${formatDayShort(day)}`;
  let timer = 0;
  /** True when the run just finished beat the best for its clock. */
  let newBest = false;
  let settled = false;

  /** Put a finished run in the books. The day's run counts once; any run can set a best for its clock. */
  function settle(): void {
    if (!run.over || settled) return;
    settled = true;
    const earlier = store.totals(blitzRecord(run.seconds))?.best ?? 0;
    newBest = store.best(blitzRecord(run.seconds), run.correct) && earlier > 0;
    if (!run.practice) record(day, 'blitz', run.correct, 0, stage.today);
  }

  function stopTimer(): void {
    window.clearInterval(timer);
    timer = 0;
  }

  /** Redraw only the clock. The question stays put so buttons are never rebuilt under a finger. */
  function paintClock(): void {
    const left = timeLeft(run, stage.app.now());
    const clock = stage.root.querySelector<HTMLElement>('.clock');
    if (!clock) return;
    clock.style.setProperty('--left', `${((left / (run.seconds * 1000)) * 100).toFixed(1)}%`);
    clock.classList.toggle('is-low', left <= 10_000);
    const text = stage.root.querySelector<HTMLElement>('[data-left]');
    if (text) text.textContent = String(Math.ceil(left / 1000));
  }

  function tick(): void {
    const change = tickBlitz(run, stage.app.now());
    if (change === 'over') {
      stopTimer();
      settle();
      stage.announce(`Time. ${run.correct} right.`);
      draw(true);
      window.scrollTo(0, 0);
    } else if (change === 'next') {
      draw(false);
    } else {
      paintClock();
    }
  }

  function start(): void {
    if (run.startedAt !== null) return;
    startBlitz(run, stage.app.now());
    draw(true);
    timer = window.setInterval(tick, TICK_MS);
  }

  function choose(choice: number): void {
    if (!answerBlitz(run, choice, stage.app.now())) return;
    draw(false);
    const last = run.log.at(-1)!;
    const picked = stage.root.querySelector('.choice.is-picked');
    if (last.hit && picked) burst(picked, 8);
    else replay(stage.root.querySelector('.sheet'), 'is-shaking');
  }

  function setSeconds(value: number): void {
    seconds = value;
    if (run.startedAt === null) {
      run.seconds = value;
      draw(false);
      stage.root.querySelector<HTMLElement>(`[data-seconds="${value}"]`)?.focus({ preventScroll: true });
    }
  }

  function again(): void {
    stopTimer();
    run = deal(true);
    runs.set(day, run);
    settled = false;
    newBest = false;
    draw(true);
    window.scrollTo(0, 0);
  }

  const bar = (compact: boolean): HTMLElement => topBar(lineupLink(day, stage.today, 'Lineup', 'back'), `Blitz, ${compact ? formatDayCompact(day) : formatDayShort(day)}`);

  function intro(): HTMLElement {
    return h(
      'section',
      { class: 'blitz blitz--intro', 'data-mode': 'blitz', 'data-day': day, 'data-practice': String(run.practice) },
      bar(true),
      h(
        'article',
        { class: 'sheet sheet--intro', 'data-surface': 'mixed' },
        h('div', { class: 'prize' }, icon('clock', { scale: 4 })),
        h('h1', { class: 'sheet__ask', tabindex: -1, 'data-focus': true }, 'Blitz'),
        h('p', { class: 'sheet__lede' }, 'Answer as many as you can before the clock runs out. A miss holds you up for a moment, so guessing costs time.'),
        h(
          'div',
          { class: 'picker', role: 'group', 'aria-label': 'Length of the clock' },
          ...BLITZ_SECONDS.map((value) =>
            h(
              'button',
              { class: 'chip', type: 'button', 'data-seconds': value, 'aria-pressed': String(value === run.seconds), 'aria-label': `${value} seconds`, onclick: () => setSeconds(value) },
              `${value} sec`,
            ),
          ),
        ),
        h('button', { class: 'button button--primary', type: 'button', 'data-start': true, onclick: start }, 'Start the clock'),
        h('p', { class: 'note' }, run.practice ? practiceNote() : 'Today’s deck is the same for everyone.'),
      ),
    );
  }

  function practiceNote(): string {
    const done = store.finished(day, 'blitz');
    return done ? `Practice run, reshuffled. Your run on the day’s deck: ${done.score} right.` : 'Practice run, reshuffled.';
  }

  function running(): HTMLElement {
    const question = blitzQuestion(run)!;
    const now = stage.app.now();
    const shown = showingAnswer(run, now);
    const last = shown ? run.log.at(-1)! : null;
    const left = timeLeft(run, now);
    const clock = h('div', { class: 'clock', role: 'timer', 'aria-label': 'Time left' }, h('span', { class: 'clock__fill' }));
    clock.style.setProperty('--left', `${((left / (run.seconds * 1000)) * 100).toFixed(1)}%`);
    if (left <= 10_000) clock.classList.add('is-low');
    return h(
      'section',
      { class: 'blitz blitz--run', 'data-mode': 'blitz', 'data-day': day, 'data-question': run.index + 1, 'data-correct': run.correct, 'data-practice': String(run.practice) },
      bar(true),
      h(
        'div',
        { class: 'hud hud--blitz' },
        h('p', { class: 'hud__time' }, h('strong', { class: 'hud__number', 'data-left': true }, String(Math.ceil(left / 1000))), h('span', { 'aria-hidden': 'true' }, ' s'), srOnly(' seconds left')),
        clock,
        h('p', { class: 'hud__count' }, h('strong', { class: `hud__number${shown && last?.hit ? ' is-new' : ''}`, 'data-correct-count': true }, String(run.correct)), ' right'),
      ),
      questionSheet(question, { revealed: shown, choice: last ? last.choice : null }, pool.sources, choose, { compact: true }),
      shown && last
        ? h('p', { class: `blitz__flash blitz__flash--${last.hit ? 'hit' : 'miss'}`, role: 'status' }, mark(last.hit ? 'check' : 'cross', 2), last.hit ? 'Correct' : 'Not this time')
        : null,
    );
  }

  function finished(): HTMLElement {
    const answered = run.log.length;
    const text = blitzShareText(day, run.correct, run.seconds, modeChallengeUrl(stage.app.pageUrl(), 'blitz', day));
    const best = store.totals(blitzRecord(run.seconds))?.best ?? 0;
    const news = takeNews(day, 'blitz');
    return h(
      'section',
      { class: 'result result--blitz', 'data-mode': 'blitz', 'data-day': day, 'data-score': run.correct, 'data-answered': answered, 'data-seconds': run.seconds, 'data-practice': String(run.practice) },
      bar(false),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': 'mixed' },
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__lead' }, 'You got '), h('span', { class: 'score__number' }, `${run.correct} right`)),
        tierBadge(blitzTier(run.correct, run.seconds)),
        newsBanner(newBest ? { streak: news?.streak ?? null, best: true } : news, { bestText: `New best for ${run.seconds} seconds` }),
        h('p', { class: 'score__line' }, `${answered} answered in ${run.seconds} seconds.`),
        best > run.correct ? h('p', { class: 'note', 'data-best': best }, `Your best with ${run.seconds} seconds: ${best} right.`) : null,
        run.practice
          ? h('p', { class: 'note' }, 'Practice run, reshuffled. Your first run each day is the day’s deck, the one everybody gets.')
          : shareBox(text),
        h('div', { class: 'again' }, h('button', { class: 'button button--quiet', type: 'button', 'data-again': true, onclick: again }, 'Play again, reshuffled')),
      ),
      answered > 0
        ? h(
            'details',
            { class: 'review' },
            h('summary', {}, 'Check your answers'),
            h(
              'ol',
              { class: 'review__list' },
              ...run.log.map((entry) =>
                h(
                  'li',
                  { class: `review__item review__item--${entry.hit ? 'hit' : 'miss'}` },
                  h('p', { class: 'review__q' }, mark(entry.hit ? 'check' : 'cross', 2), srOnly(entry.hit ? 'Correct: ' : 'Missed: '), `${contextLine(entry.question)}. ${askLine(entry.question)}`),
                  h('p', { class: 'review__a' }, showName(revealLines(entry.question, entry.choice).join(' '))),
                  sourceLine(pool.sources[entry.question.source], 'review__source'),
                ),
              ),
            ),
          )
        : null,
    );
  }

  function draw(withFocus: boolean): void {
    if (run.over) stage.show(finished(), `Your score, ${title}`, withFocus);
    else if (run.startedAt === null) stage.show(intro(), title, withFocus);
    else stage.show(running(), title, withFocus);
  }

  // A run that was left with the clock going carries on (and may be over by now).
  if (run.startedAt !== null && !run.over) {
    tickBlitz(run, stage.app.now());
    if (!run.over) timer = window.setInterval(tick, TICK_MS);
  }
  settle();
  draw(focus);

  return {
    onKey(event) {
      if (run.over) return false;
      if (run.startedAt === null) {
        if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
          start();
          return true;
        }
        return false;
      }
      const question = blitzQuestion(run);
      if (!question) return false;
      const choice = choiceFromKey(event, question.mechanic, choiceCount(question));
      if (choice === -1) return false;
      choose(choice);
      return true;
    },
    dispose: stopTimer,
  };
}
