import { rankedAmong, seasonContext, statInfo, type League } from './shared/catalog';
import { correctChoice, distances } from './shared/evaluate';
import { formatNumber, formatUnits, ordinal } from './shared/format';
import { subjectsOf } from './shared/keys';
import type { Question, Subject } from './shared/types';

/**
 * Every sentence a question puts on screen is built here from the structured
 * question, so the wording can change without touching published data, and
 * every number shown is read straight from the record.
 */

/** "2023–24 NHL regular season" */
export function contextLine(question: Question): string {
  return seasonContext(question.league, question.seasonLabel, question.seasonNote);
}

/** The question itself. Always names the stat. */
export function askLine(question: Question): string {
  const stat = statInfo(question.league, question.stat);
  switch (question.mechanic) {
    case 'more':
      return `Who had more ${stat.name}?`;
    case 'line':
      return `Higher or lower than ${formatNumber(question.benchmark)} ${stat.name}?`;
    case 'closest':
      return `How many ${stat.name}?`;
  }
}

/** A short instruction under the question, when the task needs one. */
export function hintLine(question: Question): string | null {
  switch (question.mechanic) {
    case 'more':
      return null;
    case 'line':
      return `${formatNumber(question.benchmark)} is the benchmark: a round number set near the real total, never equal to it.`;
    case 'closest':
      return 'Pick the closest number.';
  }
}

export function explainLine(question: Question): string | null {
  return statInfo(question.league, question.stat).explain ?? null;
}

/** The label on each choice, in choice order. */
export function choiceLabels(question: Question): string[] {
  switch (question.mechanic) {
    case 'more':
      return [question.a.name, question.b.name];
    case 'line':
      return ['Higher', 'Lower'];
    case 'closest':
      return question.options.map(formatNumber);
  }
}

/** One line that names a question after the fact: who it was about, which stat, which season. */
export function recapLine(question: Question): string {
  const stat = statInfo(question.league, question.stat);
  const season = `${question.seasonLabel} ${question.league.toUpperCase()}`;
  switch (question.mechanic) {
    case 'more':
      return `${question.a.name} or ${question.b.name}, ${stat.name}, ${season}`;
    case 'line':
      return `${question.subject.name}, higher or lower than ${formatNumber(question.benchmark)} ${stat.name}, ${season}`;
    case 'closest':
      return `${question.subject.name}, ${stat.name}, ${season}`;
  }
}

export function verdictLine(hit: boolean): string {
  return hit ? 'Correct' : 'Not this time';
}

/** What actually happened, with every number: both totals and the gap, or the total and each distance. */
export function revealLines(question: Question, choice: number): string[] {
  const stat = statInfo(question.league, question.stat);
  const correct = correctChoice(question);
  const lines: string[] = [];
  switch (question.mechanic) {
    case 'more': {
      const [winner, loser] = correct === 0 ? [question.a, question.b] : [question.b, question.a];
      lines.push(
        `${winner.name} had ${formatNumber(winner.value)} ${stat.name}, ${loser.name} had ${formatNumber(loser.value)}.`,
        `The difference: ${formatUnits(winner.value - loser.value, stat)}.`,
      );
      break;
    }
    case 'line': {
      const { subject, benchmark } = question;
      const gap = Math.abs(subject.value - benchmark);
      lines.push(
        `${subject.name} finished with ${formatNumber(subject.value)} ${stat.name}, ${formatUnits(gap, stat)} ${
          subject.value > benchmark ? 'above' : 'below'
        } the benchmark of ${formatNumber(benchmark)}.`,
      );
      break;
    }
    case 'closest': {
      const { subject, options } = question;
      const d = distances(subject.value, options);
      const picked = options[choice] as number;
      const best = options[correct] as number;
      const off = (distance: number): string => (distance === 0 ? 'exactly right' : `off by ${formatNumber(distance)}`);
      lines.push(`${subject.name} finished with ${formatNumber(subject.value)} ${stat.name}.`);
      if (choice === correct) {
        lines.push(`Your pick, ${formatNumber(picked)}, was the closest: ${off(d[choice] as number)}.`);
      } else {
        lines.push(
          `Your pick, ${formatNumber(picked)}, was ${off(d[choice] as number)}. The closest was ${formatNumber(best)}, ${off(d[correct] as number)}.`,
        );
      }
      break;
    }
  }
  for (const subject of subjectsOf(question)) {
    const note = combinedNote(subject);
    if (note) lines.push(note);
  }
  return lines;
}

/** A place this high in a season is worth pointing out after the answer. */
export const KICKER_PLACES = 10;

/** "the most goals in the NHL", "the 3rd-most rushing yards among running backs". Null below the top ten. */
function standingPhrase(question: Pick<Question, 'league' | 'stat'>, subject: Subject): string | null {
  if (subject.place === undefined || subject.place < 1 || subject.place > KICKER_PLACES) return null;
  const stat = statInfo(question.league, question.stat).name;
  const rank = subject.place === 1 ? 'most' : `${ordinal(subject.place)}-most`;
  return `the ${rank} ${stat} ${rankedAmong(question.league, question.stat)}`;
}

/** Where one total stood that season, as a sentence, or null when it was outside the top ten. */
export function standingLine(league: League, stat: string, subject: Subject): string | null {
  const phrase = standingPhrase({ league, stat }, subject);
  return phrase ? `That ${subject.tied ? 'tied for' : 'was'} ${phrase} that season.` : null;
}

/** "had" for a place of his own, "tied for" when someone else had the same total. */
function standingVerb(subject: Subject): string {
  return subject.tied ? 'tied for' : 'had';
}

/**
 * One more fact once the answer is out: where the total stood that season.
 * Only said for a top-ten place, and only from the place recorded with the
 * question, so it never claims more than the records hold. Null otherwise.
 */
export function kickerLine(question: Question): string | null {
  if (question.mechanic !== 'more') {
    return standingLine(question.league, question.stat, question.subject);
  }
  const [winner, loser] = question.a.value >= question.b.value ? [question.a, question.b] : [question.b, question.a];
  const first = standingPhrase(question, winner);
  const second = standingPhrase(question, loser);
  if (first && second) return `${winner.name} ${standingVerb(winner)} ${first} that season. ${loser.name} ${standingVerb(loser)} ${second}.`;
  if (first) return `${winner.name} ${standingVerb(winner)} ${first} that season.`;
  if (second) return `${loser.name} ${standingVerb(loser)} ${second} that season.`;
  return null;
}

/** Margins this thin, as a share of the bigger number, get a tag of their own. */
const CLOSE_SHARE = 0.03;

/** A short tag for a result decided by very little, or a guess that was exactly right. Null otherwise. */
export function closeCall(question: Question, choice: number): string | null {
  switch (question.mechanic) {
    case 'more': {
      const high = Math.max(question.a.value, question.b.value);
      const gap = Math.abs(question.a.value - question.b.value);
      return gap <= Math.max(1, high * CLOSE_SHARE) ? 'Photo finish' : null;
    }
    case 'line': {
      const gap = Math.abs(question.subject.value - question.benchmark);
      return gap <= Math.max(1, question.benchmark * CLOSE_SHARE) ? 'Right at the line' : null;
    }
    case 'closest':
      return question.options[choice] === question.subject.value ? 'Bullseye' : null;
  }
}

/** Traded players carry one combined season total. Say so, so nobody recounts a single team's share. */
export function combinedNote(subject: Subject): string | null {
  if (!subject.combined) return null;
  const teams = subject.teams && subject.teams.length > 1 ? subject.teams.join(' and ') : 'more than one team';
  return `${subject.name}’s total is combined across ${teams}.`;
}
