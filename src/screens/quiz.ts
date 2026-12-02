import { record, takeNews, type News } from '../celebrate';
import { h } from '../dom';
import { burst, replay } from '../fx';
import { factsShown } from '../modes/deck';
import { finishSet, nextSet } from '../modes/packs';
import { roundTier } from '../modes/tiers';
import { PACKS_SEARCH, modeChallengeUrl, packChallengeUrl, packSearch } from '../router';
import type { RoundId } from '../shared/catalog';
import { formatDayCompact, formatDayShort } from '../shared/dates';
import { choiceCount, isCorrect } from '../shared/evaluate';
import type { ArcadePool } from '../shared/extras';
import { PACK_SETS, packSets, specialQuestions, type Pack } from '../shared/packs';
import type { Question, SourceRef } from '../shared/types';
import { packShareText, specialShareText } from '../share';
import { icon } from '../sprites';
import { advance, answer, currentQuestion, isFinished, newSitting, results, score, type RoundSaved, type Sitting } from '../state';
import { onErase, store } from '../store';
import { backTo, lineupLink, newsBanner, shareBox, squares, tierBadge, topBar } from '../views/common';
import { dailyShelf } from '../views/daily';
import { announcement, hitRun, nextButton, progressBar, questionSheet } from '../views/round';
import { choiceFromKey, isNextKey, settleReveal, type Screen, type Stage } from './types';

const SCORE_LINE = ['Nothing landed this time.', 'One on the board.', 'Two on the board.', 'A hat trick.', 'One away from a perfect set.', 'Five for five. A perfect set.'];

/** What the two kinds of themed set (the day's special, a set from a pack) each bring to the same screen. */
interface Quiz {
  kind: 'special' | 'pack';
  /** The pack's name, shown above the score. */
  name: string;
  /** Under the name on the result: what kind of set this was. */
  label: string;
  title: string;
  where: string;
  surface: RoundId;
  sources: Record<string, SourceRef>;
  sitting(): Sitting;
  back(): HTMLAnchorElement;
  /** Called after every answer and every move on. */
  keep(): void;
  news(): News | null;
  /** What follows the score inside the result sheet: sharing, and what to play next. */
  extras(): Array<HTMLElement | null>;
  /** What follows the result sheet. */
  after(): HTMLElement | null;
  attrs: Record<string, string | number>;
}

function run(stage: Stage, quiz: Quiz, focus: boolean): Screen {
  function choose(choice: number): void {
    const sitting = quiz.sitting();
    const question = currentQuestion(sitting);
    if (!question || !answer(sitting, choice, stage.app.now())) return;
    quiz.keep();
    draw(false);
    stage.announce(announcement(question, choice));
    settleReveal(stage.root);
    const picked = stage.root.querySelector('.choice.is-picked');
    if (isCorrect(question, choice) && picked) burst(picked);
    else replay(stage.root.querySelector('.sheet'), 'is-shaking');
  }

  function next(): void {
    if (!advance(quiz.sitting(), stage.app.now())) return;
    quiz.keep();
    stage.announce('');
    draw(true);
    window.scrollTo(0, 0);
  }

  function playing(): HTMLElement {
    const sitting = quiz.sitting();
    const question = currentQuestion(sitting) as Question;
    const last = sitting.index === sitting.questions.length - 1;
    const state = { revealed: sitting.revealed, choice: sitting.revealed ? (sitting.answers[sitting.index] as number) : null };
    return h(
      'section',
      { class: 'round round--quiz', 'data-mode': quiz.kind, 'data-question': sitting.index + 1, ...quiz.attrs },
      topBar(quiz.back(), quiz.where),
      progressBar(results(sitting), sitting.index, sitting.questions.length),
      questionSheet(question, state, quiz.sources, choose, { run: sitting.revealed ? hitRun(results(sitting)) : 0 }),
      sitting.revealed ? nextButton(last ? 'See your score' : 'Next question', next) : null,
    );
  }

  function finished(): HTMLElement {
    const sitting = quiz.sitting();
    const hits = results(sitting);
    const total = score(sitting);
    const size = sitting.questions.length;
    return h(
      'section',
      { class: 'result result--quiz', 'data-mode': quiz.kind, 'data-score': total, ...quiz.attrs },
      topBar(quiz.back(), quiz.where),
      h(
        'article',
        { class: 'sheet sheet--result', 'data-surface': quiz.surface },
        total === size ? h('div', { class: 'prize' }, icon('trophy', { scale: 4 })) : null,
        h('p', { class: 'sheet__context' }, `${quiz.name}, ${quiz.label}`),
        h('h1', { class: 'score', tabindex: -1, 'data-focus': true }, h('span', { class: 'score__lead' }, 'You got '), h('span', { class: 'score__number' }, `${total} of ${size}`)),
        squares(hits, size, 'Your answers, in order'),
        tierBadge(roundTier(total, size)),
        newsBanner(quiz.news(), { bestText: 'Your best on this set' }),
        h('p', { class: 'score__line' }, SCORE_LINE[total] ?? ''),
        ...quiz.extras(),
      ),
      quiz.after(),
    );
  }

  function draw(withFocus: boolean): void {
    if (isFinished(quiz.sitting())) stage.show(finished(), `Your score, ${quiz.title}`, withFocus);
    else stage.show(playing(), quiz.title, withFocus);
  }

  if (isFinished(quiz.sitting())) quiz.keep();
  draw(focus);

  return {
    onKey(event) {
      const sitting = quiz.sitting();
      if (isFinished(sitting)) return false;
      const question = currentQuestion(sitting) as Question;
      if (!sitting.revealed) {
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

/** The questions of a day's special, and the pack they come from. */
export function specialFor(pool: ArcadePool, day: string, rounds: readonly Question[]): { pack: Pack; questions: Question[] } {
  return specialQuestions(pool.questions, pool.id, day, factsShown(rounds));
}

/**
 * The day's special: five questions on the weekday's theme, the same five for
 * everyone, saved and counted like a round.
 */
export function openSpecial(stage: Stage, pool: ArcadePool, day: string, rounds: readonly Question[], focus: boolean): Screen {
  const { pack, questions } = specialFor(pool, day, rounds);
  const sitting = newSitting(questions, store.state<RoundSaved>(day, 'special')?.answers ?? []);
  return run(
    stage,
    {
      kind: 'special',
      name: pack.name,
      label: day === stage.today ? 'today’s special' : `special for ${formatDayCompact(day)}`,
      title: `${pack.name}, ${formatDayShort(day)}`,
      where: `${pack.name}, ${formatDayCompact(day)}`,
      surface: pack.surface,
      sources: pool.sources,
      sitting: () => sitting,
      back: () => lineupLink(day, stage.today, 'Lineup', 'back'),
      keep() {
        const saved: RoundSaved = { answers: [...sitting.answers], hits: results(sitting) };
        store.saveState(day, 'special', saved);
        if (isFinished(sitting)) record(day, 'special', score(sitting), questions.length, stage.today);
      },
      news: () => {
        const news = takeNews(day, 'special');
        return news ? { ...news, best: false } : null;
      },
      extras: () => [
        shareBox(specialShareText(day, pack.name, results(sitting), modeChallengeUrl(stage.app.pageUrl(), 'special', day))),
        h('div', { class: 'again' }, h('a', { class: 'button button--quiet', href: packSearch(pack.id), 'data-nav': packSearch(pack.id), 'data-pack-link': pack.id }, `More ${pack.name}: play the pack`)),
      ],
      after: () => dailyShelf(day, stage.today),
      attrs: { 'data-day': day, 'data-pack': pack.id },
    },
    focus,
  );
}

/** Sets in progress, for this visit only: a set can be replayed whenever, so only its result is kept. */
const sittings = new Map<string, Sitting>();
onErase(() => sittings.clear());

/** One set from a pack. `set` counts from 0. */
export function openPackSet(stage: Stage, pool: ArcadePool, pack: Pack, set: number, focus: boolean): Screen {
  const questions = packSets(pool.questions, pool.id, pack)[set] as Question[];
  const key = `${pool.id}/${pack.id}/${set}`;
  // A set left half played carries on for the visit. Opening one that was finished starts it again.
  const held = sittings.get(key);
  let sitting = held && !isFinished(held) ? held : newSitting(questions);
  sittings.set(key, sitting);
  let settled = false;
  let better = false;
  let screen: Screen = {};

  function again(): void {
    sitting = newSitting(questions);
    sittings.set(key, sitting);
    settled = false;
    better = false;
    screen = open(true);
    window.scrollTo(0, 0);
  }

  function open(withFocus: boolean): Screen {
    return run(
      stage,
      {
        kind: 'pack',
        name: pack.name,
        label: `set ${set + 1} of ${PACK_SETS}`,
        title: `${pack.name}, set ${set + 1}`,
        where: `${pack.name}, set ${set + 1}`,
        surface: pack.surface,
        sources: pool.sources,
        sitting: () => sitting,
        back: () => backTo('Pack', packSearch(pack.id)),
        keep() {
          if (!isFinished(sitting) || settled) return;
          settled = true;
          better = finishSet(pool.id, pack, set, score(sitting));
        },
        news: () => (better ? { streak: null, best: true } : null),
        extras: () => {
          const upNext = nextSet(pool.id, pack, set);
          return [
            shareBox(packShareText(pack.name, set + 1, results(sitting), packChallengeUrl(stage.app.pageUrl(), pack.id, set + 1))),
            h(
              'div',
              { class: 'again again--row' },
              upNext === null
                ? h('a', { class: 'button button--primary', href: PACKS_SEARCH, 'data-nav': PACKS_SEARCH, 'data-all-packs': true }, 'Pack complete. Pick another')
                : h('a', { class: 'button button--primary', href: packSearch(pack.id, upNext + 1), 'data-nav': packSearch(pack.id, upNext + 1), 'data-next-set': upNext + 1 }, `Play set ${upNext + 1}`),
              h('button', { class: 'button button--quiet', type: 'button', 'data-again': true, onclick: again }, 'Play this set again'),
            ),
          ];
        },
        after: () => null,
        attrs: { 'data-pack': pack.id, 'data-set': set + 1 },
      },
      withFocus,
    );
  }

  screen = open(focus);
  // Keys go to whichever sitting is current, including one started with "Play this set again".
  return { onKey: (event) => screen.onKey?.(event) ?? false };
}
