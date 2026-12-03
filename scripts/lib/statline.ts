import { LEAGUES, type League } from "../../src/shared/catalog";
import { GAME_CYCLE } from "../../src/shared/games";
import type { LineKind, Person, PersonSeason } from "../../src/shared/people";
import { pickLeagues, spanStart, type Pick } from "../../src/shared/picks";
import { rngFor, weightedIndex } from "../../src/shared/rng";
import {
  STATLINE_GUESSES,
  statClues,
  type StatLinePuzzle,
  type StatLineSet,
} from "../../src/shared/statline";
import { playerRef } from "./ledger";
import { peopleSources, type PeopleStore } from "./people";

/** The number a season is judged by when choosing which one to show first. */
export const HEADLINE: Record<LineKind, string> = {
  nhl: "points",
  nba: "points",
  qb: "passYds",
  rb: "rushYds",
  wr: "recYds",
};
/** A season counts as a real season, worth showing, from this many games. */
const MIN_GAMES: Record<League, number> = { nhl: 20, nba: 20, nfl: 6 };
/** Only players a casual fan could name. */
export const STATLINE_FAMILIAR = 0.5;

export function namesFor(store: PeopleStore, league: League): string[] {
  return [
    ...new Set(store.files[league].people.map((person) => person.name)),
  ].sort((x, y) => x.localeCompare(y));
}

/** The seasons a player has inside a pick's span, best first. */
export function seasonsInSpan(
  person: Person,
  pick: Pick,
  through: Record<League, number>,
): PersonSeason[] {
  const start = spanStart(pick.span, through[person.league]);
  return person.seasons
    .filter(
      (season) =>
        season.season >= start &&
        season.season <= through[person.league] &&
        (season.line.gp ?? 0) >= MIN_GAMES[person.league],
    )
    .sort(
      (x, y) =>
        (y.line[HEADLINE[person.kind]] ?? 0) -
          (x.line[HEADLINE[person.kind]] ?? 0) || y.season - x.season,
    );
}

/**
 * One Stat Line list for a pick: a player a day, never the same player twice
 * in the list. With all three leagues the leagues take turns. A player whose
 * name another player in the league shares is never the answer.
 */
export function buildStatLine(
  store: PeopleStore,
  pick: Pick,
  through: Record<League, number>,
  id: string,
  seed: string,
): StatLineSet {
  const leagues = pickLeagues(pick);
  const names = Object.fromEntries(
    leagues.map((league) => [league, namesFor(store, league)]),
  ) as Partial<Record<League, string[]>>;
  const queues = new Map<League, Person[]>();
  for (const league of leagues) {
    const people = store.files[league].people;
    const count = new Map<string, number>();
    for (const person of people)
      count.set(person.name, (count.get(person.name) ?? 0) + 1);
    const open = people.filter(
      (person) =>
        count.get(person.name) === 1 &&
        (store.familiarity.get(playerRef(league, person.id)) ?? 0) >=
          STATLINE_FAMILIAR &&
        seasonsInSpan(person, pick, through).length > 0,
    );
    // Better-known players come up more often, but every one comes up once before the list ends.
    const rng = rngFor(seed, id, "statline", league);
    const queue: Person[] = [];
    while (open.length > 0) {
      const at = weightedIndex(
        open.map(
          (person) =>
            (store.familiarity.get(playerRef(league, person.id)) ?? 0) ** 2,
        ),
        rng,
      );
      queue.push(open.splice(at === -1 ? 0 : at, 1)[0] as Person);
    }
    queues.set(league, queue);
  }
  const puzzles: StatLinePuzzle[] = [];
  for (let day = 0; day < GAME_CYCLE; day += 1) {
    const league = leagues[day % leagues.length] as League;
    const queue = queues.get(league) ?? [];
    let made: StatLinePuzzle | null = null;
    while (!made && queue.length > 0) {
      const person = queue.shift() as Person;
      const seasons = seasonsInSpan(person, pick, through).slice(0, 2);
      const all = person.seasons;
      const puzzle: StatLinePuzzle = {
        league,
        answer: (names[league] as string[]).indexOf(person.name),
        kind: person.kind,
        position: person.position,
        seasons,
        ...(person.college
          ? {
              college: person.college,
              ...(person.highSchool ? { highSchool: true as const } : {}),
            }
          : {}),
        ...(person.born ? { born: person.born } : {}),
        ...(person.draft ? { draft: person.draft } : {}),
        career: [
          (all[0] as PersonSeason).seasonLabel,
          (all.at(-1) as PersonSeason).seasonLabel,
        ],
      };
      // Every miss has to open something: a player the sources say too little about is passed over.
      if (statClues(puzzle, person.name).length === STATLINE_GUESSES - 1)
        made = puzzle;
    }
    if (!made) break;
    puzzles.push(made);
  }
  return { v: 1, id, sources: peopleSources(store, leagues), names, puzzles };
}

export { LEAGUES };
