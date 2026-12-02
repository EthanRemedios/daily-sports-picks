import { record } from '../celebrate';
import { burst, replay } from '../fx';
import { QUESTIONS_PER_ROUND, ROUND_NAME, type RoundId } from '../shared/catalog';
import { formatDayShort } from '../shared/dates';
import { choiceCount, isCorrect } from '../shared/evaluate';
import type { DayManifest, Question } from '../shared/types';
import { advance, answer, currentQuestion, isFinished, results, roundRecord, score, startAttempt, type RoundSaved } from '../state';
import { store } from '../store';
import { resultView } from '../views/result';
import { announcement, roundView, type RoundHandlers } from '../views/round';
import { choiceFromKey, isNextKey, settleReveal, type Screen, type Stage } from './types';

/** A daily round: five questions, one answer each, then the score. */
export function openRound(stage: Stage, manifest: DayManifest, day: string, round: RoundId, focus: boolean): Screen {
  const id = roundRecord(round);
  const attempt = startAttempt(day, round, manifest.rounds[round], store.state<RoundSaved>(day, id)?.answers ?? []);
  const title = `${ROUND_NAME[round]} round, ${formatDayShort(day)}`;

  /** Every answer is saved as it is given, so a reload carries on instead of starting over. */
  function keep(): void {
    const saved: RoundSaved = { answers: [...attempt.answers], hits: results(attempt) };
    store.saveState(day, id, saved);
    if (isFinished(attempt)) record(day, id, score(attempt), QUESTIONS_PER_ROUND, stage.today);
  }

  const handlers: RoundHandlers = {
    choose(choice) {
      const question = currentQuestion(attempt);
      if (!question || !answer(attempt, choice, stage.app.now())) return;
      keep();
      draw(false);
      stage.announce(announcement(question, choice));
      settleReveal(stage.root);
      const picked = stage.root.querySelector('.choice.is-picked');
      if (isCorrect(question, choice) && picked) burst(picked);
      else replay(stage.root.querySelector('.sheet'), 'is-shaking');
    },
    next() {
      if (!advance(attempt, stage.app.now())) return;
      keep();
      stage.announce('');
      draw(true);
      window.scrollTo(0, 0);
    },
  };

  function draw(withFocus: boolean): void {
    if (isFinished(attempt)) stage.show(resultView(attempt, stage.today, stage.app), `Your score, ${title}`, withFocus);
    else stage.show(roundView(attempt, manifest, stage.today, handlers), title, withFocus);
  }

  if (isFinished(attempt)) keep();
  draw(focus);

  return {
    onKey(event) {
      if (isFinished(attempt)) return false;
      const question = currentQuestion(attempt) as Question;
      if (!attempt.revealed) {
        const choice = choiceFromKey(event, question.mechanic, choiceCount(question));
        if (choice === -1) return false;
        handlers.choose(choice);
        return true;
      }
      if (isNextKey(event)) {
        handlers.next();
        return true;
      }
      return false;
    },
  };
}
