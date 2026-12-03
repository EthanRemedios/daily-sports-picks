import { onErase, store } from './store';

/**
 * What a result screen may make a fuss about, worked out at the moment a game
 * is recorded: the first finish of the day keeps the streak alive, and a score
 * can beat the best on record. Each piece of news is told once.
 */
export interface News {
  /** The streak after this finish, when this was the finish that counted today. Otherwise null. */
  streak: number | null;
  /** True when the score beat an earlier best. Never true the first time a game is played. */
  best: boolean;
}

const fresh = new Map<string, News>();
/** True from the moment a game is first recorded until its result screen has gone up. */
let justFinished = false;

onErase(() => {
  fresh.clear();
  justFinished = false;
});

function key(day: string, id: string): string {
  return `${day}|${id}`;
}

/**
 * Record that a game is over (see Store.finish) and note anything worth
 * celebrating for its result screen. Returns true when this was the first
 * finish of that game for that day.
 */
export function record(day: string, id: string, score: number, max: number, today: string): boolean {
  const before = store.streak(today);
  // Read before the finish is recorded: afterwards the best already includes this score.
  const earlier = store.totals(id);
  if (!store.finish(day, id, score, max, today)) return false;
  const after = store.streak(today);
  const news: News = {
    streak: !before.playedToday && after.playedToday ? after.current : null,
    best: earlier !== null && earlier.played > 0 && score > earlier.best,
  };
  if (news.streak !== null || news.best) fresh.set(key(day, id), news);
  justFinished = true;
  return true;
}

/** True once, for the first screen shown after a game was recorded. */
export function takeFinish(): boolean {
  const was = justFinished;
  justFinished = false;
  return was;
}

/** The news for a result that was just recorded, handed over once. */
export function takeNews(day: string, id: string): News | null {
  const news = fresh.get(key(day, id)) ?? null;
  fresh.delete(key(day, id));
  return news;
}

/** The games that make up a day's card: the special and the five daily games. */
export function dayCard(special: boolean): string[] {
  return [...(special ? ['special'] : []), 'cuts', 'squads', 'rank', 'bust', 'nameplate'];
}

/** True when a game on the card was finished that day, with any pick. */
function playedOn(done: Record<string, unknown>, game: string): boolean {
  return Object.keys(done).some((id) => id === game || id.startsWith(`${game}@`));
}

/** How much of a day's card has been played. */
export function dayProgress(day: string, special: boolean): { done: boolean[]; count: number; total: number } {
  const finished = store.doneOn(day);
  const done = dayCard(special).map((game) => playedOn(finished, game));
  return { done, count: done.filter(Boolean).length, total: done.length };
}
