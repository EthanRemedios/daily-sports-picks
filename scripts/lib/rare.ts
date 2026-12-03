import {
  LEAGUE_INFO,
  STATS,
  statInfo,
  type League,
} from "../../src/shared/catalog";
import { formatNumber } from "../../src/shared/format";
import { GAME_CYCLE } from "../../src/shared/games";
import type { Person } from "../../src/shared/people";
import { pickLeagues, spanStart, type Pick } from "../../src/shared/picks";
import {
  RARE_PROMPTS,
  rarityAt,
  type Rarity,
  type RarePrompt,
  type RareSet,
} from "../../src/shared/rare";
import { rngFor, shuffled } from "../../src/shared/rng";
import { playerRef } from "./ledger";
import { keptFloor, peopleSources, type PeopleStore } from "./people";
import { namesFor } from "./statline";

/**
 * Rare Finds prompts. Every prompt is "a player with a season of at least T
 * in one stat", sometimes narrowed by team, birthplace or school. T is always
 * above the lowest total the fact pool keeps for every season in the span, so
 * every player who could be a right answer is in the pool: nobody is told a
 * correct answer is wrong because the game never heard of him.
 */

/** Fewest and most right answers a prompt may have. */
export const RARE_MIN = 6;
export const RARE_MAX = 80;

const NICE = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 7.5, 8, 9];
function niceNumbers(low: number, high: number): number[] {
  const out: number[] = [];
  for (let power = 1; power <= high * 10; power *= 10)
    for (const step of NICE) {
      const value = Math.round(step * power);
      if (value > low && value <= high) out.push(value);
    }
  return [...new Set(out)].sort((x, y) => x - y);
}

/** How a season of at least T reads. */
function seasonPhrase(league: League, stat: string, value: number): string {
  const n = formatNumber(value);
  const phrases: Record<string, string> = {
    "nhl|goals": `a ${n}-goal season`,
    "nhl|assists": `a ${n}-assist season`,
    "nhl|points": `a ${n}-point season`,
    "nba|points": `a ${n}-point season`,
    "nba|assists": `a ${n}-assist season`,
    "nba|threes": `${n} or more made threes in a season`,
    "nfl|passing_yards": `a ${n}-yard passing season`,
    "nfl|rushing_yards": `a ${n}-yard rushing season`,
    "nfl|receiving_tds": `${n} or more receiving touchdowns in a season`,
  };
  return phrases[`${league}|${stat}`] ?? `${n} ${stat} in a season`;
}

function who(league: League, stat: string): string {
  if (league === "nfl")
    return stat === "passing_yards"
      ? "a quarterback"
      : stat === "rushing_yards"
        ? "a running back"
        : "a receiver or tight end";
  return `an ${LEAGUE_INFO[league].name} player`;
}

function spanText(seasons: number[], labels: Map<number, string>): string {
  const first = labels.get(seasons[0] as number) as string;
  const last = labels.get(seasons.at(-1) as number) as string;
  return `${first} to ${last}`;
}

interface Candidate {
  prompt: RarePrompt;
  family: string;
}

export function buildRare(
  store: PeopleStore,
  pick: Pick,
  through: Record<League, number>,
  id: string,
  seed: string,
): RareSet {
  const leagues = pickLeagues(pick);
  const names = Object.fromEntries(
    leagues.map((league) => [league, namesFor(store, league)]),
  ) as Partial<Record<League, string[]>>;
  const floor = keptFloor(store.facts);
  const candidates: Candidate[] = [];

  for (const league of leagues) {
    const start = spanStart(pick.span, through[league]);
    const labels = new Map<number, string>();
    for (const record of store.facts.records)
      if (record.league === league)
        labels.set(record.season, record.seasonLabel);
    const seasons = [...labels.keys()]
      .filter((season) => season >= start && season <= through[league])
      .sort((x, y) => x - y);
    const when = spanText(seasons, labels);
    const people = new Map(
      store.files[league].people.map((person) => [person.id, person]),
    );

    for (const stat of STATS[league]) {
      // Everyone at or above T in any season of the span, and the season(s) he did it.
      const records = store.facts.records.filter(
        (record) =>
          record.league === league &&
          record.stat === stat.key &&
          seasons.includes(record.season),
      );
      if (records.length === 0) continue;
      const lowest = Math.max(
        ...seasons.map(
          (season) =>
            floor.get(`${league}|${stat.key}|${season}`) ??
            Number.POSITIVE_INFINITY,
        ),
      );
      if (!Number.isFinite(lowest)) continue;
      const best = Math.max(...records.map((record) => record.value));
      const thresholds = niceNumbers(lowest, best);
      const reaching = (value: number): typeof records =>
        records.filter((record) => record.value >= value);

      const make = (
        text: string,
        ids: string[],
        family: string,
        key: string,
      ): void => {
        const unique = [...new Set(ids)];
        if (unique.length < RARE_MIN || unique.length > RARE_MAX) return;
        const ranked = unique
          .map((playerId) => ({
            playerId,
            familiar: store.familiarity.get(playerRef(league, playerId)) ?? 0,
            name: people.get(playerId)?.name,
          }))
          .filter(
            (
              entry,
            ): entry is { playerId: string; familiar: number; name: string } =>
              Boolean(entry.name),
          )
          .sort(
            (x, y) => y.familiar - x.familiar || x.name.localeCompare(y.name),
          );
        const indexes = new Map<number, Rarity>();
        ranked.forEach((entry, place) => {
          const index = (names[league] as string[]).indexOf(entry.name);
          if (index >= 0 && !indexes.has(index))
            indexes.set(index, rarityAt(place, ranked.length));
        });
        candidates.push({
          family,
          prompt: {
            id: `${league}:${key}:${pick.span}`,
            league,
            text,
            answers: [...indexes.entries()],
          },
        });
      };

      // Plain thresholds: a hard one and an easier one.
      const plain = thresholds.filter((value) => {
        const count = new Set(reaching(value).map((record) => record.playerId))
          .size;
        return count >= 10 && count <= RARE_MAX;
      });
      for (const value of plain) {
        make(
          `Name ${who(league, stat.key)} with ${seasonPhrase(league, stat.key, value)}, ${when}`,
          reaching(value).map((record) => record.playerId),
          `${league}|${stat.key}|plain`,
          `${stat.key}:${value}`,
        );
      }

      // One season: "a 30-goal season in 2018–19". Each season has its own floor, so its own thresholds.
      for (const season of seasons) {
        const own = records.filter((record) => record.season === season);
        const seasonFloor = floor.get(`${league}|${stat.key}|${season}`);
        if (own.length === 0 || seasonFloor === undefined) continue;
        const options = niceNumbers(
          seasonFloor,
          Math.max(...own.map((record) => record.value)),
        ).filter((value) => {
          const count = own.filter((record) => record.value >= value).length;
          return count >= 8 && count <= 40;
        });
        const label = labels.get(season) as string;
        // An easier and a harder one, where the season allows two.
        for (const value of [
          ...new Set([
            options[Math.floor(options.length / 4)],
            options[Math.floor((3 * options.length) / 4)],
          ]),
        ]) {
          if (value === undefined) continue;
          make(
            `Name ${who(league, stat.key)} with ${formatNumber(value)} or more ${statInfo(league, stat.key).name} in ${label}`,
            own
              .filter((record) => record.value >= value)
              .map((record) => record.playerId),
            `${league}|${stat.key}|season`,
            `${stat.key}:${value}:season:${season}`,
          );
        }
      }

      // Narrowed by team, birthplace or school, at the lowest threshold that is still certain.
      const base = thresholds[0];
      if (base === undefined) continue;
      const hits = reaching(base);
      const byTeam = new Map<string, string[]>();
      for (const record of hits) {
        const season = people
          .get(record.playerId)
          ?.seasons.find((one) => one.season === record.season);
        if (season?.teams.length === 1)
          (
            byTeam.get(season.teams[0] as string) ??
            byTeam
              .set(season.teams[0] as string, [])
              .get(season.teams[0] as string)!
          ).push(record.playerId);
      }
      for (const [team, ids] of byTeam) {
        const where = league === "nfl" ? `the ${team}` : `the ${team}`;
        make(
          `Name ${who(league, stat.key)} with ${seasonPhrase(league, stat.key, base)} for ${where}, ${when}`,
          ids,
          `${league}|${stat.key}|team`,
          `${stat.key}:${base}:team:${team}`,
        );
      }
      const byPlace = new Map<string, string[]>();
      const bySchool = new Map<string, string[]>();
      for (const record of hits) {
        const person = people.get(record.playerId) as Person | undefined;
        // Only the NHL's birthplaces cover (almost) everyone; the NBA's cover current rosters only.
        if (league === "nhl" && person?.country)
          (
            byPlace.get(person.country) ??
            byPlace.set(person.country, []).get(person.country)!
          ).push(record.playerId);
        if (person?.college && !person.highSchool)
          (
            bySchool.get(person.college) ??
            bySchool.set(person.college, []).get(person.college)!
          ).push(record.playerId);
      }
      for (const [country, ids] of byPlace) {
        if (country === "Canada") continue; // most of the league: not a narrowing
        make(
          `Name ${who(league, stat.key)} born in ${country} with ${seasonPhrase(league, stat.key, base)}, ${when}`,
          ids,
          `${league}|${stat.key}|born`,
          `${stat.key}:${base}:born:${country}`,
        );
      }
      for (const [school, ids] of bySchool) {
        make(
          `Name ${who(league, stat.key)} who went to ${school} and had ${seasonPhrase(league, stat.key, base)}, ${when}`,
          ids,
          `${league}|${stat.key}|school`,
          `${stat.key}:${base}:school:${school}`,
        );
      }
    }
  }

  // Seven a day: never two of one family (league, stat and kind) on one day, and the leagues mixed.
  const rng = rngFor(seed, id, "rare");
  const open = shuffled(candidates, rng);
  const days: RarePrompt[][] = [];
  while (days.length < GAME_CYCLE) {
    const day: Candidate[] = [];
    const families = new Set<string>();
    const perLeague = new Map<League, number>();
    const cap = Math.ceil(RARE_PROMPTS / leagues.length);
    for (let i = 0; i < open.length && day.length < RARE_PROMPTS; i += 1) {
      const one = open[i] as Candidate;
      if (
        families.has(one.family) ||
        (perLeague.get(one.prompt.league) ?? 0) >= cap
      )
        continue;
      day.push(one);
      families.add(one.family);
      perLeague.set(
        one.prompt.league,
        (perLeague.get(one.prompt.league) ?? 0) + 1,
      );
    }
    // A thin pick may have fewer families than prompts in a day: let a family come twice rather than stop.
    for (let i = 0; i < open.length && day.length < RARE_PROMPTS; i += 1) {
      const one = open[i] as Candidate;
      if (!day.includes(one)) day.push(one);
    }
    if (day.length < RARE_PROMPTS) break;
    for (const one of day) open.splice(open.indexOf(one), 1);
    days.push(day.map((one) => one.prompt));
  }
  return { v: 1, id, sources: peopleSources(store, leagues), names, days };
}
