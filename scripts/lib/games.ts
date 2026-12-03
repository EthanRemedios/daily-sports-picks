import { LEAGUES, LEAGUE_INFO, STATS, leaderNoun, statInfo, type League } from '../../src/shared/catalog';
import type { MysterySet } from '../../src/shared/extras';
import { formatNumber } from '../../src/shared/format';
import {
  BUST_CARDS,
  BUST_PASSES,
  CUT_SIZE,
  GAME_CYCLE,
  RANK_CARDS,
  SQUAD_GROUPS,
  SQUAD_SIZE,
  bestBust,
  boardKey,
  countSplits,
  nameWords,
  plateAnswer,
  plateLetters,
  squadBoards,
  type BustPuzzle,
  type BustSet,
  type CutsBoard,
  type CutsSet,
  type NameplateEntry,
  type NameplateSet,
  type RankPuzzle,
  type RankSet,
  type SquadGroup,
  type SquadPuzzle,
  type SquadRule,
  type SquadSet,
  type StatCard,
} from '../../src/shared/games';
import { rngFor, shuffled, weightedIndex } from '../../src/shared/rng';
import { MYSTERY_PLAYERS, knownPlayers, mainRole, mysteryPlayer, seasonLeaders } from './extras';
import { recordKey, type FactRecord, type FactStore } from './facts';
import { Pool, sourceRefs } from './generate';
import { playerRef } from './ledger';
import { tuningFor } from './tuning';

/**
 * The five daily games run on prebuilt puzzle lists, generated here from the
 * same fact records as everything else:
 *
 *   cuts.json       Deep Cuts: season leaderboards to name a player from
 *   squads.json     Squads: sixteen players in four hidden groups
 *   rank.json       Blind Rank: five season totals to put in order
 *   bust.json       Bust: eight cards and a number to reach without going over
 *   nameplate.json  Nameplate: a surname to spell out
 *
 * Every list holds GAME_CYCLE days. Nothing is written by hand except the short
 * word lists behind the name groups in Squads, which are words, not statistics.
 */

export interface GamesBundle {
  cuts: CutsSet;
  squads: SquadSet;
  rank: RankSet;
  bust: BustSet;
  nameplate: NameplateSet;
}

/**
 * How a list is built. The defaults are the original lists (all three leagues,
 * every season on file, a full cycle or an error). A daily pick (one league,
 * the last few seasons) narrows `leagues`, builds from fewer facts and may end
 * short: a thin slice of the records cannot always fill a whole cycle, and a
 * shorter list simply comes round sooner.
 */
export interface ListOptions {
  leagues?: readonly League[];
  /** Stop at the first day that cannot be built, instead of failing, once at least this many days are built. */
  shortAfter?: number;
}

function shortOk(options: ListOptions, built: number): boolean {
  return options.shortAfter !== undefined && built >= options.shortAfter;
}

/** A player is fair game for a tile or a card when a casual fan could know the name. */
export const FAMILIAR = 0.6;

function byText(x: string, y: string): number {
  return x < y ? -1 : x > y ? 1 : 0;
}

// ------------------------------------------------------------------ people

export interface Person {
  league: League;
  id: string;
  name: string;
  /** The role held most often. */
  role: string;
  familiar: number;
  records: FactRecord[];
}

export function peopleOf(facts: FactStore, pool: Pool = new Pool(facts)): Person[] {
  const byRef = new Map<string, FactRecord[]>();
  for (const record of facts.records) {
    const ref = playerRef(record.league, record.playerId);
    const list = byRef.get(ref);
    if (list) list.push(record);
    else byRef.set(ref, [record]);
  }
  return [...byRef.entries()]
    .map(([ref, records]) => {
      const first = records[0] as FactRecord;
      return { league: first.league, id: first.playerId, name: first.player, role: mainRole(records), familiar: pool.familiarity.get(ref) ?? 0, records };
    })
    .sort((x, y) => LEAGUES.indexOf(x.league) - LEAGUES.indexOf(y.league) || byText(x.name, y.name) || byText(x.id, y.id));
}

function firstSeasonLabel(facts: FactStore, league: League): string {
  let first: FactRecord | null = null;
  for (const record of facts.records) if (record.league === league && (!first || record.season < first.season)) first = record;
  if (!first) throw new Error(`No fact records for ${league}`);
  return first.seasonLabel;
}

// --------------------------------------------------------------- Deep Cuts

/** The season's records for one stat, best first. */
function seasonRows(pool: Pool, league: League, stat: string, season: number): FactRecord[] {
  return [...(pool.bySeasonStat.get(`${league}|${stat}|${season}`) ?? [])].sort((x, y) => y.value - x.value || byText(x.player, y.player) || byText(x.playerId, y.playerId));
}

/**
 * A board can only be used when nobody level with tenth place could have been
 * left out of the records: the tenth total has to be above the smallest total kept.
 */
export function boardIsWhole(values: readonly number[]): boolean {
  if (values.length < CUT_SIZE) return false;
  const sorted = [...values].sort((x, y) => y - x);
  return (sorted[CUT_SIZE - 1] as number) > (sorted.at(-1) as number);
}

function rotated<T>(items: readonly T[], by: number): T[] {
  const shift = ((by % items.length) + items.length) % items.length;
  return [...items.slice(shift), ...items.slice(0, shift)];
}

export function buildCuts(facts: FactStore, pool: Pool, id: string, seed: string, options: ListOptions = {}): CutsSet {
  const leagues = options.leagues ?? LEAGUES;
  if (leagues.length === 1) return buildLeagueCuts(facts, pool, id, seed, leagues[0] as League);
  const names = {} as Record<League, string[]>;
  const boards: CutsBoard[] = [];
  const order = {} as Record<string, number[]>;

  for (const league of leagues) {
    const own = [...new Set(facts.records.filter((record) => record.league === league).map((record) => record.player))].sort(byText);
    names[league] = own;
    const at = new Map(own.map((name, i) => [name, i]));
    const seasons = pool.seasons.get(league) ?? [];
    const base = shuffled(seasons, rngFor(seed, id, 'cuts', league));

    // One list of seasons per stat, each starting a third of the way round from the last,
    // so the same season never comes up for two stats in the same few days.
    const lists = STATS[league].map((stat, j) => {
      const usable: number[] = [];
      for (const season of rotated(base, Math.round((j * base.length) / STATS[league].length))) {
        const rows = seasonRows(pool, league, stat.key, season);
        if (!boardIsWhole(rows.map((row) => row.value))) continue;
        const first = rows[0] as FactRecord;
        boards.push({
          league,
          stat: stat.key,
          season,
          seasonLabel: first.seasonLabel,
          ...(first.seasonNote ? { seasonNote: first.seasonNote } : {}),
          source: first.source,
          rows: rows.map((row) => [at.get(row.player) as number, row.value]),
        });
        usable.push(boards.length - 1);
      }
      if (usable.length === 0) throw new Error(`Deep Cuts: no usable ${league.toUpperCase()} ${stat.key} season. Keep more players per season (POOL_DEPTH).`);
      return usable;
    });
    order[league] = Array.from({ length: GAME_CYCLE }, (_, day) => {
      const list = lists[day % lists.length] as number[];
      return list[Math.floor(day / lists.length) % list.length] as number;
    });
  }
  return { v: 1, id, sources: sourceRefs(facts), names, boards, order };
}

/**
 * Deep Cuts for one league: three boards a day, one per stat, each from a
 * different season where it can be. Each stat's list runs through every
 * usable season before any comes back.
 */
function buildLeagueCuts(facts: FactStore, pool: Pool, id: string, seed: string, league: League): CutsSet {
  const own = [...new Set(facts.records.filter((record) => record.league === league).map((record) => record.player))].sort(byText);
  const at = new Map(own.map((name, i) => [name, i]));
  const boards: CutsBoard[] = [];
  const order: Record<string, number[]> = {};
  const seasons = pool.seasons.get(league) ?? [];
  const base = shuffled(seasons, rngFor(seed, id, 'cuts', league));
  STATS[league].forEach((stat, j) => {
    const usable: number[] = [];
    for (const season of rotated(base, Math.round((j * base.length) / STATS[league].length))) {
      const rows = seasonRows(pool, league, stat.key, season);
      if (!boardIsWhole(rows.map((row) => row.value))) continue;
      const first = rows[0] as FactRecord;
      boards.push({
        league,
        stat: stat.key,
        season,
        seasonLabel: first.seasonLabel,
        ...(first.seasonNote ? { seasonNote: first.seasonNote } : {}),
        source: first.source,
        rows: rows.map((row) => [at.get(row.player) as number, row.value]),
      });
      usable.push(boards.length - 1);
    }
    if (usable.length === 0) throw new Error(`Deep Cuts: no usable ${league.toUpperCase()} ${stat.key} season in this range.`);
    order[stat.key] = usable;
  });
  return { v: 1, id, sources: sourceRefs(facts), names: { [league]: own } as Record<League, string[]>, boards, order };
}

/**
 * The season leaderboards Deep Cuts can show on the day at `offset`: the board
 * whose turn it is in each league, and the stand-ins that take over when that
 * board would touch the day's four rounds.
 */
export function cutsBoardsOn(cuts: CutsSet, offset: number): Set<string> {
  const half = Math.floor(GAME_CYCLE / 2);
  const out = new Set<string>();
  for (const list of Object.values(cuts.order)) {
    for (const step of [0, half, half + 1, half + 2]) {
      const board = cuts.boards[list[(offset + step) % list.length] as number] as CutsBoard;
      out.add(boardKey(board.league, board.stat, board.season));
    }
  }
  return out;
}

// ---------------------------------------------------- Blind Rank and Bust

function cardOf(record: FactRecord): StatCard {
  return { id: record.playerId, name: record.player, season: record.season, seasonLabel: record.seasonLabel, ...(record.seasonNote ? { note: record.seasonNote } : {}), value: record.value };
}

function familiarRecords(pool: Pool, league: League, stat: string, skip: (record: FactRecord) => boolean): FactRecord[] {
  return (pool.byLeagueStat.get(`${league}|${stat}`) ?? [])
    .filter((record) => (pool.familiarity.get(playerRef(league, record.playerId)) ?? 0) >= FAMILIAR && !skip(record))
    .sort((x, y) => x.value - y.value || byText(x.playerId, y.playerId) || x.season - y.season);
}

/** Two totals have to differ by this much before a player is asked to put them in order. */
function clearGap(league: League, stat: string, larger: number): number {
  return Math.max(tuningFor(league, stat).lineMinGap, Math.ceil(larger * 0.03));
}

function isSorted(values: readonly number[]): boolean {
  const up = values.every((value, i) => i === 0 || value > (values[i - 1] as number));
  const down = values.every((value, i) => i === 0 || value < (values[i - 1] as number));
  return up || down;
}

/** Which league and stat the puzzle at a place in the list is about. Blind Rank and Bust never share a league on a day. */
export function rankSubject(offset: number, leagues: readonly League[] = LEAGUES): { league: League; stat: string } {
  const league = leagues[offset % leagues.length] as League;
  return { league, stat: STATS[league][Math.floor(offset / leagues.length) % 3]!.key };
}

export function bustSubject(offset: number, leagues: readonly League[] = LEAGUES): { league: League; stat: string } {
  const league = leagues[(offset + 1) % leagues.length] as League;
  return { league, stat: STATS[league][(Math.floor(offset / leagues.length) + 1) % 3]!.key };
}

export function buildRank(pool: Pool, id: string, seed: string, cuts: CutsSet, options: ListOptions = {}): RankSet {
  const used = new Set<string>();
  const puzzles: RankPuzzle[] = [];
  for (let day = 0; day < GAME_CYCLE; day += 1) {
    const { league, stat } = rankSubject(day, options.leagues);
    const avoid = cutsBoardsOn(cuts, day);
    const records = familiarRecords(pool, league, stat, (record) => used.has(recordKey(record)) || avoid.has(boardKey(league, stat, record.season)));
    let picked: FactRecord[] | null = null;
    let rng = rngFor(seed, id, 'rank', day, 0);
    for (let attempt = 0; attempt < 300 && !picked; attempt += 1) {
      rng = rngFor(seed, id, 'rank', day, attempt);
      const hand: FactRecord[] = [];
      // One total from each fifth of the range, lowest first, so the five are spread out.
      for (let band = 0; band < RANK_CARDS; band += 1) {
        const slice = records.slice(Math.floor((band * records.length) / RANK_CARDS), Math.floor(((band + 1) * records.length) / RANK_CARDS));
        const previous = hand.at(-1);
        const open = slice.filter(
          (record) => !hand.some((taken) => taken.playerId === record.playerId) && (!previous || record.value - previous.value >= clearGap(league, stat, record.value)),
        );
        const at = weightedIndex(open.map((record) => pool.weight(record)), rng);
        if (at === -1) break;
        hand.push(open[at] as FactRecord);
      }
      if (hand.length === RANK_CARDS) picked = hand;
    }
    if (!picked && shortOk(options, puzzles.length)) break;
    if (!picked) throw new Error(`Blind Rank: not enough ${league.toUpperCase()} ${stat} totals for day ${day + 1} of ${GAME_CYCLE}. Import more seasons or keep more players per season.`);
    for (const record of picked) used.add(recordKey(record));
    // Dealt in a shuffled order that is never simply the answer.
    let dealt = shuffled(picked, rng);
    for (let again = 0; again < 20 && isSorted(dealt.map((record) => record.value)); again += 1) dealt = shuffled(picked, rng);
    puzzles.push({ league, stat, source: (picked[0] as FactRecord).source, cards: dealt.map(cardOf) });
  }
  return { v: 1, id, sources: sourceRefs(pool.store), puzzles };
}

export function buildBust(pool: Pool, id: string, seed: string, cuts: CutsSet, options: ListOptions = {}): BustSet {
  const used = new Set<string>();
  const puzzles: BustPuzzle[] = [];
  for (let day = 0; day < GAME_CYCLE; day += 1) {
    const { league, stat } = bustSubject(day, options.leagues);
    const avoid = cutsBoardsOn(cuts, day);
    const records = familiarRecords(pool, league, stat, (record) => used.has(recordKey(record)) || avoid.has(boardKey(league, stat, record.season)));
    let puzzle: BustPuzzle | null = null;
    let deck: FactRecord[] = [];
    for (let attempt = 0; attempt < 300 && !puzzle; attempt += 1) {
      const rng = rngFor(seed, id, 'bust', day, attempt);
      deck = [];
      const open = [...records];
      while (deck.length < BUST_CARDS && open.length > 0) {
        const at = weightedIndex(open.map((record) => pool.weight(record)), rng);
        if (at === -1) break;
        const [record] = open.splice(at, 1) as [FactRecord];
        if (deck.some((taken) => taken.playerId === record.playerId || taken.value === record.value)) continue;
        deck.push(record);
      }
      if (deck.length < BUST_CARDS) continue;
      // The target is the total of three or four of the cards, reachable only by letting at least one go by.
      const size = rng() < 0.5 ? 3 : 4;
      const places = shuffled(Array.from({ length: BUST_CARDS }, (_, i) => i), rng).slice(0, size).sort((x, y) => x - y);
      const passed = (places.at(-1) as number) + 1 - size;
      if (passed < 1 || passed > BUST_PASSES) continue;
      const target = places.reduce((sum, place) => sum + (deck[place] as FactRecord).value, 0);
      const candidate: BustPuzzle = { league, stat, source: (deck[0] as FactRecord).source, target, cards: deck.map(cardOf) };
      if (bestBust(candidate) === target) puzzle = candidate;
    }
    if (!puzzle && shortOk(options, puzzles.length)) break;
    if (!puzzle) throw new Error(`Bust: not enough ${league.toUpperCase()} ${stat} totals for day ${day + 1} of ${GAME_CYCLE}. Import more seasons or keep more players per season.`);
    for (const record of deck) used.add(recordKey(record));
    puzzles.push(puzzle);
  }
  return { v: 1, id, sources: sourceRefs(pool.store), puzzles };
}

// ------------------------------------------------------------------- Squads

/**
 * Words for the name groups. `core` words can be chosen as members of a
 * group; `loose` words are close enough that a player could argue the point,
 * so a name carrying one is never put in a different group of the same grid.
 */
export const WORD_LISTS: Record<string, { label: string; core: readonly string[]; loose: readonly string[] }> = {
  colors: {
    label: 'Surnames that are colors',
    core: ['Brown', 'White', 'Green', 'Gray', 'Grey', 'Black', 'Rose', 'Silver', 'Gold', 'Blue'],
    loose: ['Redd', 'Browne', 'Greene', 'Whyte', 'Blackmon', 'Whiteside', 'Greenway'],
  },
  jobs: {
    label: 'Surnames that are jobs',
    core: ['Cook', 'Baker', 'Butler', 'Carpenter', 'Mason', 'Miller', 'Hunter', 'Fisher', 'Cooper', 'Smith', 'Carter', 'Shepherd', 'Archer', 'Knight', 'Farmer', 'Brewer', 'Potter', 'Singer', 'Barber', 'Weaver', 'Sawyer', 'Tanner', 'Porter'],
    loose: ['Taylor', 'Turner', 'Parker', 'Walker', 'Wheeler', 'Marshall', 'Gardner', 'Page', 'Chandler', 'Wright', 'Skinner', 'Ward', 'Bowman', 'Fuller', 'Glover', 'Tucker', 'Clark', 'Clarke', 'Foster', 'Bishop', 'Shepard', 'Sanders', 'Spencer', 'Ryder', 'Cooke', 'Coleman', 'Harper', 'Piper', 'Driver', 'Judge', 'King', 'Major', 'Pope', 'Prince', 'Duke', 'Earl'],
  },
  presidents: {
    label: 'Surnames of U.S. presidents',
    core: ['Washington', 'Adams', 'Jefferson', 'Madison', 'Monroe', 'Jackson', 'Harrison', 'Tyler', 'Polk', 'Taylor', 'Fillmore', 'Pierce', 'Buchanan', 'Lincoln', 'Johnson', 'Grant', 'Hayes', 'Garfield', 'Arthur', 'Cleveland', 'McKinley', 'Roosevelt', 'Taft', 'Wilson', 'Harding', 'Coolidge', 'Hoover', 'Truman', 'Eisenhower', 'Kennedy', 'Nixon', 'Ford', 'Carter', 'Reagan', 'Bush', 'Clinton', 'Obama', 'Trump', 'Biden'],
    loose: [],
  },
  nature: {
    label: 'Surnames from the great outdoors',
    core: ['Rivers', 'Brooks', 'Hill', 'Woods', 'Wood', 'Stone', 'Fields', 'Moss', 'Reed', 'Rice', 'Bush', 'Rose', 'Flowers', 'Snow', 'Frost', 'Marsh', 'Lake', 'Forrest'],
    loose: ['Field', 'Banks', 'Meadows', 'Beach', 'Pond', 'Dale', 'Glenn', 'Ford', 'Burns', 'Storm', 'Hills', 'Rivera', 'Brook', 'Wolf', 'Wolfe', 'Fox', 'Bird', 'Byrd', 'Lamb', 'Swift', 'Hawk', 'Drake', 'Crow', 'Crowe', 'Heath', 'Park', 'Parks', 'Garland', 'Berry', 'Branch', 'Cherry', 'Thorn', 'Thornton', 'Moon', 'Starr', 'Sun', 'Sky'],
  },
};

/** Surname endings distinctive enough to make a group. */
export const ENDINGS = ['son', 'ton', 'man', 'ley', 'ov', 'ic', 'in', 'er', 'ski', 'nen', 'ell', 'ard', 'ey', 'on', 'ne'] as const;

/** Positions small enough to make a group without swallowing the grid. */
const ROLE_GROUPS: Record<League, Record<string, string>> = {
  nhl: { D: 'Defensemen' },
  nba: { C: 'Centers' },
  nfl: { TE: 'Tight ends', QB: 'Quarterbacks' },
};

/** Short forms that read as the same first name, so "Mike" and "Michael" never sit in different groups of a grid about first names. */
const SAME_FIRST: ReadonlyArray<readonly string[]> = [
  ['Mike', 'Michael', 'Mikey', 'Mikael', 'Mikhail'],
  ['Steve', 'Steven', 'Stephen', 'Stefan', 'Stephon'],
  ['Tony', 'Anthony', 'Antoine', 'Antonio'],
  ['Jim', 'Jimmy', 'James', 'Jamie'],
  ['Joe', 'Joseph', 'Joey', 'Josef'],
  ['Dave', 'David', 'Davey'],
  ['Tom', 'Tommy', 'Thomas', 'Tomas'],
  ['Jon', 'John', 'Jonathan', 'Johnny', 'Jonny', 'Jonathon'],
  ['Pat', 'Patrick', 'Patrik', 'Patrice'],
  ['Nick', 'Nicholas', 'Nicolas', 'Nic', 'Nico', 'Nik', 'Niklas', 'Nicklas', 'Nikolaj', 'Nikola', 'Nikita'],
  ['Bob', 'Bobby', 'Robert', 'Rob', 'Robby'],
  ['Bill', 'Billy', 'William', 'Will', 'Willie'],
  ['Dan', 'Danny', 'Daniel'],
  ['Marc', 'Mark', 'Marcus', 'Markus'],
  ['Kris', 'Chris', 'Christian', 'Christopher', 'Kristian'],
  ['Jeff', 'Jeffrey', 'Geoff'],
  ['Zach', 'Zack', 'Zachary', 'Zac'],
  ['Drew', 'Andrew', 'Andy', 'Andre', 'Andrei'],
  ['Alex', 'Alexander', 'Alexandre', 'Aleksander', 'Alexei', 'Alexis', 'Alec', 'Aleksandr'],
  ['Matt', 'Matthew', 'Mathew', 'Mats', 'Matthias'],
  ['Josh', 'Joshua'],
  ['Sam', 'Samuel', 'Sammy'],
  ['Ben', 'Benjamin', 'Benny'],
  ['Jake', 'Jacob', 'Jakob', 'Jakub'],
  ['Eric', 'Erik', 'Erick'],
  ['Brian', 'Bryan'],
  ['Sean', 'Shawn', 'Shaun'],
  ['Jason', 'Jayson'],
  ['Kyle', 'Kyler'],
  ['Ty', 'Tyler', 'Tyrese', 'Tyreek', 'Tyrod'],
];

function fold(text: string): string {
  return plateLetters(text).toLowerCase();
}

function firstWord(name: string): string {
  return nameWords(name)[0] ?? '';
}

function lastWord(name: string): string {
  return nameWords(name).at(-1) ?? '';
}

/** True when two first names read as the same name. */
export function sameFirst(x: string, y: string): boolean {
  const a = fold(x);
  const b = fold(y);
  if (a === b || a.startsWith(b) || b.startsWith(a)) return true;
  return SAME_FIRST.some((group) => group.some((name) => fold(name) === a) && group.some((name) => fold(name) === b));
}

interface SquadWorld {
  facts: FactStore;
  pool: Pool;
  people: Person[];
  /** league|stat|season -> the best total */
  leaders: Map<string, number>;
  since: Record<League, string>;
  /** Who fits each rule, worked out once per rule. */
  members: Map<string, Set<Person>>;
}

export function squadWorld(facts: FactStore, pool: Pool = new Pool(facts)): SquadWorld {
  return {
    facts,
    pool,
    people: peopleOf(facts, pool),
    leaders: seasonLeaders(facts),
    since: Object.fromEntries(LEAGUES.filter((league) => facts.records.some((record) => record.league === league)).map((league) => [league, firstSeasonLabel(facts, league)])) as Record<League, string>,
    members: new Map(),
  };
}

/** Does the player belong to the group, going only by the fact records and his name? */
export function squadFits(rule: SquadRule, person: Person, world: SquadWorld): boolean {
  const key = ruleKey(rule);
  let members = world.members.get(key);
  if (!members) {
    members = new Set(world.people.filter((one) => fitsRule(rule, one, world)));
    world.members.set(key, members);
  }
  return members.has(person);
}

function fitsRule(rule: SquadRule, person: Person, world: SquadWorld): boolean {
  switch (rule.kind) {
    case 'first':
      return firstWord(person.name) === rule.name;
    case 'initials': {
      const words = nameWords(person.name);
      return words.length >= 2 && fold(words[0] as string)[0] === fold(words.at(-1) as string)[0];
    }
    case 'ending': {
      const surname = fold(lastWord(person.name));
      return surname.length > rule.suffix.length && surname.endsWith(rule.suffix);
    }
    case 'start': {
      const surname = fold(lastWord(person.name));
      return surname.length > rule.prefix.length && surname.startsWith(rule.prefix.toLowerCase());
    }
    case 'double':
      return /(.)\1/.test(fold(lastWord(person.name)).replace(/[^a-z]/g, ''));
    case 'length':
      return /^[a-z]+$/.test(fold(lastWord(person.name))) && fold(lastWord(person.name)).length === rule.letters;
    case 'letters':
      return /^(?:[A-Z]\.?){2,3}$/.test(firstWord(person.name));
    case 'mark':
      return rule.mark === 'apostrophe' ? /['’]/.test(person.name) : /-/.test(person.name);
    case 'camel':
      return nameWords(person.name).some((word) => /[a-z][A-Z]/.test(word));
    case 'word': {
      const list = WORD_LISTS[rule.list];
      return Boolean(list) && [...(list?.core ?? []), ...(list?.loose ?? [])].some((word) => fold(word) === fold(lastWord(person.name)));
    }
    case 'role':
      return person.league === rule.league && person.role === rule.role;
    case 'leader':
      return person.league === rule.league && person.records.some((record) => record.stat === rule.stat && record.value === world.leaders.get(`${record.league}|${record.stat}|${record.season}`));
    case 'club':
      return person.league === rule.league && person.records.some((record) => record.stat === rule.stat && record.value >= rule.least);
    case 'top': {
      if (person.league !== rule.league) return false;
      const rows = seasonRows(world.pool, rule.league, rule.stat, rule.season);
      const cut = rows[rule.size - 1]?.value;
      return cut !== undefined && person.records.some((record) => record.stat === rule.stat && record.season === rule.season && record.value >= cut);
    }
  }
}

/** Could a player reasonably think the name belongs, even though by the rule it does not? */
function squadLooks(rule: SquadRule, person: Person): boolean {
  if (rule.kind === 'first') return sameFirst(firstWord(person.name), rule.name);
  // "Mac" reads like "Mc" to most people.
  if (rule.kind === 'start' && rule.prefix === 'Mc') return /^mac[^aeiou]/.test(fold(lastWord(person.name)));
  return false;
}

const LEVEL: Record<SquadRule['kind'], number> = { initials: 0, first: 0, ending: 0, start: 0, double: 0, length: 0, letters: 0, mark: 0, camel: 0, word: 1, role: 1, club: 2, leader: 2, top: 3 };

const COUNT_WORDS: Record<number, string> = { 3: 'Three', 4: 'Four', 5: 'Five' };

export function squadLabel(rule: SquadRule, scope: League | 'mixed', world: SquadWorld): string {
  switch (rule.kind) {
    case 'first':
      return `First name: ${rule.name}`;
    case 'initials':
      return 'Same first and last initial';
    case 'ending':
      return `Surnames ending in -${rule.suffix.toUpperCase()}`;
    case 'start':
      return `Surnames starting with ${rule.prefix === 'Mc' ? 'Mc' : rule.prefix.toUpperCase()}`;
    case 'double':
      return 'Surnames with a double letter';
    case 'length':
      return `${COUNT_WORDS[rule.letters] ?? String(rule.letters)}-letter surnames`;
    case 'letters':
      return 'First names that are initials';
    case 'mark':
      return rule.mark === 'apostrophe' ? 'Names with an apostrophe' : 'Names with a hyphen';
    case 'camel':
      return 'A capital letter in the middle of a name';
    case 'word':
      return WORD_LISTS[rule.list]?.label ?? '';
    case 'role': {
      const plural = ROLE_GROUPS[rule.league][rule.role] ?? rule.role;
      return scope === 'mixed' ? `${LEAGUE_INFO[rule.league].name} ${plural.toLowerCase()}` : plural;
    }
    case 'leader': {
      const stat = statInfo(rule.league, rule.stat).name;
      const noun = leaderNoun(rule.league, rule.stat);
      const whom = noun.one === 'player' || noun.one === 'quarterback' ? `the ${LEAGUE_INFO[rule.league].name}` : `all ${noun.many}`;
      return `Led ${whom} in ${stat} (since ${world.since[rule.league]})`;
    }
    case 'club': {
      const name = LEAGUE_INFO[rule.league].name;
      return `${formatNumber(rule.least)}+ ${statInfo(rule.league, rule.stat).name} in ${/^[AEIOUN]/.test(name) ? 'an' : 'a'} ${name} season (since ${world.since[rule.league]})`;
    }
    case 'top': {
      const noun = leaderNoun(rule.league, rule.stat);
      const label = seasonRows(world.pool, rule.league, rule.stat, rule.season)[0]?.seasonLabel ?? String(rule.season);
      const who = noun.one === 'player' || noun.one === 'quarterback' ? '' : ` ${noun.many}`;
      return `Top ${rule.size}${who} in ${statInfo(rule.league, rule.stat).name}, ${label} ${LEAGUE_INFO[rule.league].name}`;
    }
  }
}

/** Groups about the name itself, not about what the player did. */
function isNameRule(rule: SquadRule): boolean {
  return LEVEL[rule.kind] === 0 || rule.kind === 'word';
}

function ruleKey(rule: SquadRule): string {
  return JSON.stringify(rule);
}

/** Round numbers a "club" can be set at, per stat. */
const CLUB_STEP: Record<League, Record<string, number>> = {
  nhl: { goals: 5, assists: 5, points: 10 },
  nba: { points: 100, assists: 50, threes: 25 },
  nfl: { passing_yards: 250, rushing_yards: 100, receiving_tds: 1 },
};

interface Category {
  rule: SquadRule;
  family: 'name' | 'role' | 'stat' | 'top';
  /** Players in scope who may be shown on a tile and who fit the rule. */
  members: Person[];
}

function isTile(person: Person, sameNames: ReadonlyMap<string, number>): boolean {
  return person.familiar >= FAMILIAR && nameWords(person.name).length === 2 && person.name.length <= 20 && sameNames.get(person.name) === 1;
}

function categoriesFor(scope: League | 'mixed', world: SquadWorld): { tiles: Person[]; categories: Category[] } {
  const inScope = world.people.filter((person) => scope === 'mixed' || person.league === scope);
  const sameNames = new Map<string, number>();
  for (const person of inScope) sameNames.set(person.name, (sameNames.get(person.name) ?? 0) + 1);
  const tiles = inScope.filter((person) => isTile(person, sameNames));
  const leagues = scope === 'mixed' ? [...LEAGUES] : [scope];
  const categories: Category[] = [];
  const offer = (rule: SquadRule, family: Category['family'], choose: (person: Person) => boolean = () => true): void => {
    const members = tiles.filter((person) => squadFits(rule, person, world) && choose(person));
    if (members.length >= SQUAD_SIZE) categories.push({ rule, family, members });
  };

  for (const name of [...new Set(tiles.map((person) => firstWord(person.name)))].sort(byText)) offer({ kind: 'first', name }, 'name');
  offer({ kind: 'initials' }, 'name');
  for (const suffix of ENDINGS) offer({ kind: 'ending', suffix }, 'name');
  offer({ kind: 'start', prefix: 'Mc' }, 'name');
  // Two opening letters shared by at least five surnames, so the group can be drawn more than one way.
  const openings = new Map<string, number>();
  for (const person of tiles) {
    const surname = fold(lastWord(person.name));
    if (/^[a-z]{3,}$/.test(surname) && !surname.startsWith('mc')) openings.set(surname.slice(0, 2), (openings.get(surname.slice(0, 2)) ?? 0) + 1);
  }
  for (const [opening, count] of [...openings.entries()].sort((x, y) => byText(x[0], y[0]))) if (count >= 5) offer({ kind: 'start', prefix: opening }, 'name');
  offer({ kind: 'double' }, 'name');
  offer({ kind: 'length', letters: 4 }, 'name');
  offer({ kind: 'letters' }, 'name');
  offer({ kind: 'mark', mark: 'apostrophe' }, 'name');
  offer({ kind: 'mark', mark: 'hyphen' }, 'name');
  offer({ kind: 'camel' }, 'name');
  for (const list of Object.keys(WORD_LISTS).sort(byText)) {
    const core = new Set((WORD_LISTS[list]?.core ?? []).map(fold));
    offer({ kind: 'word', list }, 'name', (person) => core.has(fold(lastWord(person.name))));
  }
  for (const league of leagues) {
    for (const role of Object.keys(ROLE_GROUPS[league]).sort(byText)) offer({ kind: 'role', league, role }, 'role');
    for (const stat of STATS[league]) {
      offer({ kind: 'leader', league, stat: stat.key }, 'stat');
      // Clubs: round numbers above every season's smallest kept total, so no qualifying season can be missing.
      const own = world.facts.records.filter((record) => record.league === league && record.stat === stat.key);
      const bySeason = new Map<number, number>();
      for (const record of own) bySeason.set(record.season, Math.min(bySeason.get(record.season) ?? Number.POSITIVE_INFINITY, record.value));
      const floor = Math.max(...bySeason.values());
      const step = CLUB_STEP[league][stat.key] ?? 1;
      const top = Math.max(...own.map((record) => record.value));
      for (let least = Math.ceil((floor + 1) / step) * step; least <= top; least += step) {
        const all = new Set(own.filter((record) => record.value >= least).map((record) => record.playerId));
        if (all.size >= SQUAD_SIZE && all.size <= 12) offer({ kind: 'club', league, stat: stat.key, least }, 'stat');
      }
      for (const season of world.pool.seasons.get(league) ?? []) {
        const rows = seasonRows(world.pool, league, stat.key, season);
        const size = 5;
        // Only seasons where fifth place is clear of sixth, so the group is exactly five players.
        if (rows.length > size && (rows[size - 1] as FactRecord).value > (rows[size] as FactRecord).value) offer({ kind: 'top', league, stat: stat.key, season, size }, 'top');
      }
    }
  }
  return { tiles, categories };
}

const TEMPLATES: ReadonlyArray<ReadonlyArray<Category['family']>> = [
  ['name', 'name', 'role', 'stat'],
  ['name', 'role', 'stat', 'stat'],
  ['name', 'name', 'stat', 'stat'],
  ['name', 'stat', 'stat', 'top'],
  ['name', 'name', 'stat', 'top'],
  ['name', 'role', 'stat', 'top'],
];

/** A rule comes up at most this often among the grids of one kind (NHL, NBA, NFL, mixed), so the same heading is weeks apart. */
export const SQUAD_RULE_USES = 5;

/** How much a kind of rule is favored when a group is chosen. The plainer ones come up less. */
const APPEAL: Record<SquadRule['kind'], number> = { first: 4, word: 4, letters: 4, mark: 4, camel: 3, initials: 3, ending: 3, double: 2, length: 2, start: 1, role: 1, leader: 1, club: 1, top: 1 };

/** What a rule is "about", so one grid never has two groups on the same thing. */
function topicOf(rule: SquadRule): string {
  switch (rule.kind) {
    case 'first':
      return 'first';
    case 'initials':
      return 'initials';
    case 'ending':
      return 'ending';
    case 'start':
      return 'start';
    case 'camel':
      return 'camel';
    case 'double':
      return 'double';
    case 'length':
      return 'length';
    case 'letters':
      return 'letters';
    case 'mark':
      return `mark:${rule.mark}`;
    case 'word':
      return `word:${rule.list}`;
    case 'role':
      return `role:${rule.league}`;
    default:
      return `stat:${rule.league}:${rule.stat}`;
  }
}

export const SQUAD_SCOPES: ReadonlyArray<League | 'mixed'> = ['nhl', 'nba', 'nfl', 'mixed'];

export function squadScope(offset: number): League | 'mixed' {
  return SQUAD_SCOPES[offset % SQUAD_SCOPES.length] as League | 'mixed';
}

/** Every reason a grid is not fair. Empty means exactly one way to solve it. */
export function squadProblems(puzzle: SquadPuzzle, world: SquadWorld): string[] {
  const problems: string[] = [];
  const inScope = world.people.filter((person) => puzzle.scope === 'mixed' || person.league === puzzle.scope);
  if (puzzle.groups.length !== SQUAD_GROUPS) return [`needs ${SQUAD_GROUPS} groups`];
  const names = puzzle.groups.flatMap((group) => group.members);
  if (puzzle.groups.some((group) => group.members.length !== SQUAD_SIZE)) problems.push(`every group needs ${SQUAD_SIZE} names`);
  if (new Set(names).size !== names.length) problems.push('a name appears twice');
  const tiles = new Map<string, Person>();
  for (const name of names) {
    const matches = inScope.filter((person) => person.name === name);
    if (matches.length !== 1) problems.push(`"${name}" is the name of ${matches.length} players here`);
    else tiles.set(name, matches[0] as Person);
  }
  if (problems.length > 0) return problems;

  const fits = puzzle.groups.map((group) => new Set(names.filter((name) => squadFits(group.rule, tiles.get(name) as Person, world))));
  puzzle.groups.forEach((group, i) => {
    if (group.label !== squadLabel(group.rule, puzzle.scope, world)) problems.push(`label "${group.label}" does not say what the rule is`);
    for (const name of group.members) if (!(fits[i] as Set<string>).has(name)) problems.push(`${name} does not belong in "${group.label}"`);
    // Name groups stay clean: nobody outside the four fits, or looks as if he might.
    if (isNameRule(group.rule)) {
      for (const name of names) {
        if (group.members.includes(name)) continue;
        const person = tiles.get(name) as Person;
        if ((fits[i] as Set<string>).has(name) || squadLooks(group.rule, person)) problems.push(`${name} could be taken for "${group.label}"`);
      }
    }
  });
  for (const group of puzzle.groups) {
    const surnames = group.members.map((name) => fold(lastWord(name)));
    if (surnames.some((surname) => surnames.filter((other) => other === surname).length > 2)) problems.push(`"${group.label}" has three players with one surname`);
  }
  const ways = countSplits(fits, names);
  if (ways !== 1) problems.push(`can be solved ${ways} ways`);
  const levels = puzzle.groups.map((group) => LEVEL[group.rule.kind]);
  if (levels.some((level, i) => i > 0 && level < (levels[i - 1] as number))) problems.push('groups are not in order, most approachable first');
  const topics = puzzle.groups.map((group) => topicOf(group.rule));
  if (new Set(topics).size !== topics.length) problems.push('two groups are about the same thing');
  return problems;
}

export function buildSquads(facts: FactStore, pool: Pool, id: string, seed: string, cuts: CutsSet, options: ListOptions = {}): SquadSet {
  const world = squadWorld(facts, pool);
  // One league: every grid is that league's. All three: the leagues in turn, and a mixed grid.
  const scopes: ReadonlyArray<League | 'mixed'> = options.leagues && options.leagues.length === 1 ? options.leagues : SQUAD_SCOPES;
  const scoped = new Map(scopes.map((scope) => [scope, categoriesFor(scope, world)] as const));
  const ruleUses = new Map<string, number>();
  const tileUses = new Map<string, number>();
  const foursomes = new Set<string>();
  const puzzles: SquadPuzzle[] = [];

  for (let day = 0; day < GAME_CYCLE; day += 1) {
    const scope = scopes[day % scopes.length] as League | 'mixed';
    const { categories } = scoped.get(scope) as { tiles: Person[]; categories: Category[] };
    const avoid = cutsBoardsOn(cuts, day);
    let made: SquadPuzzle | null = null;

    // If a league runs short of headings late in the list, let one come up once more rather than fail.
    for (let attempt = 0; attempt < 12000 && !made; attempt += 1) {
      const allowed = SQUAD_RULE_USES + Math.floor(attempt / 3000);
      const rng = rngFor(seed, id, 'squads', day, attempt);
      const template = TEMPLATES[Math.floor(rng() * TEMPLATES.length)] as ReadonlyArray<Category['family']>;

      // Choose the four groups: one per slot, never two about the same thing, leaning toward rules not used much yet.
      const chosen: Category[] = [];
      for (const family of template) {
        const open = categories.filter(
          (category) =>
            category.family === family &&
            (ruleUses.get(`${scope}|${ruleKey(category.rule)}`) ?? 0) < allowed &&
            !chosen.some((taken) => topicOf(taken.rule) === topicOf(category.rule)) &&
            !(category.rule.kind === 'top' && avoid.has(boardKey(category.rule.league, category.rule.stat, category.rule.season))),
        );
        // First the kind of rule, so one kind with many variants does not crowd out the rest; then a rule of that kind, least used first.
        const kinds = [...new Set(open.map((category) => category.rule.kind))].sort(byText);
        const kind = kinds[weightedIndex(kinds.map((one) => APPEAL[one]), rng)];
        const ofKind = open.filter((category) => category.rule.kind === kind);
        const at = weightedIndex(ofKind.map((category) => 1 / (1 + 4 * (ruleUses.get(`${scope}|${ruleKey(category.rule)}`) ?? 0)) ** 2), rng);
        if (at === -1) break;
        chosen.push(ofKind[at] as Category);
      }
      if (chosen.length !== SQUAD_GROUPS) continue;
      // A mixed grid is only mixed if its stat groups are not all one league.
      if (scope === 'mixed') {
        const leagues = new Set(chosen.flatMap((category) => ('league' in category.rule ? [category.rule.league] : [])));
        if (leagues.size < 2) continue;
      }

      // Fill the groups, the scarcest first. A name that fits one other group is a red herring: at most one per grid.
      const taken = new Map<string, Person>();
      const groups = new Map<Category, Person[]>();
      let herrings = 0;
      let failed = false;
      for (const category of [...chosen].sort((x, y) => x.members.length - y.members.length)) {
        const picked: Person[] = [];
        while (picked.length < SQUAD_SIZE) {
          const open = category.members.filter((person) => !taken.has(person.name));
          const others = chosen.filter((other) => other !== category);
          const clean = open.filter((person) => !others.some((other) => squadFits(other.rule, person, world) || squadLooks(other.rule, person)));
          const tricky = open.filter((person) => {
            const also = others.filter((other) => squadFits(other.rule, person, world));
            return also.length === 1 && (also[0] as Category).family !== 'name' && !others.some((other) => squadLooks(other.rule, person) && !squadFits(other.rule, person, world));
          });
          const useTricky = herrings === 0 && tricky.length > 0 && (clean.length === 0 || rng() < 0.12);
          const from = useTricky ? tricky : clean;
          const at = weightedIndex(from.map((person) => person.familiar ** 2 / (1 + (tileUses.get(person.name) ?? 0)) ** 2), rng);
          if (at === -1) {
            failed = true;
            break;
          }
          const person = from[at] as Person;
          // Never a third player with the same surname in one group.
          if (picked.filter((other) => fold(lastWord(other.name)) === fold(lastWord(person.name))).length >= 2) {
            taken.set(person.name, person);
            continue;
          }
          if (useTricky) herrings += 1;
          picked.push(person);
          taken.set(person.name, person);
        }
        if (failed) break;
        groups.set(category, picked);
      }
      if (failed) continue;

      const ordered = [...chosen].sort((x, y) => LEVEL[x.rule.kind] - LEVEL[y.rule.kind]);
      const puzzle: SquadPuzzle = {
        scope,
        groups: ordered.map(
          (category): SquadGroup => ({
            label: squadLabel(category.rule, scope, world),
            rule: category.rule,
            members: (groups.get(category) as Person[]).map((person) => person.name).sort(byText),
          }),
        ),
      };
      // The same four names under the same heading never come up twice.
      if (puzzle.groups.some((group) => foursomes.has(`${ruleKey(group.rule)}|${group.members.join('|')}`))) continue;
      if (squadProblems(puzzle, world).length === 0) made = puzzle;
    }
    if (!made && shortOk(options, puzzles.length)) break;
    if (!made) throw new Error(`Squads: could not build a fair grid for day ${day + 1} of ${GAME_CYCLE} (${scope}).`);
    for (const group of made.groups) {
      ruleUses.set(`${made.scope}|${ruleKey(group.rule)}`, (ruleUses.get(`${made.scope}|${ruleKey(group.rule)}`) ?? 0) + 1);
      foursomes.add(`${ruleKey(group.rule)}|${group.members.join('|')}`);
      for (const name of group.members) tileUses.set(name, (tileUses.get(name) ?? 0) + 1);
    }
    puzzles.push(made);
  }
  return { v: 1, id, puzzles };
}

// ---------------------------------------------------------------- Nameplate

/** Which league the nameplate at a place in the list comes from. */
export function nameplateLeague(offset: number, leagues: readonly League[] = LEAGUES): League {
  return leagues[(offset + 2) % leagues.length] as League;
}

/**
 * Places in a league's Mystery Player order that could be on screen the same
 * day as the nameplate at `offset`, counting the stand-ins either game falls
 * back on. The nameplate is never one of those players.
 */
export function mysteryPlacesNear(offset: number, mysteryCount: number): number[] {
  const half = Math.floor(GAME_CYCLE / 2);
  const mysteryHalf = Math.floor(mysteryCount / 2);
  // The nameplate at `offset` is on screen on its own day, or as a stand-in for the one half a list earlier (plus a step or two).
  const shownOn = (turn: number): boolean => turn === offset || [0, 1, 2].some((step) => (turn + half + step) % GAME_CYCLE === offset);
  const out = new Set<number>();
  // The two lists have different lengths, so walk one full round of both together.
  for (let day = 0; day < mysteryCount * GAME_CYCLE; day += 1) {
    if (!shownOn(day % GAME_CYCLE)) continue;
    const turn = day % mysteryCount;
    for (const step of [0, mysteryHalf, mysteryHalf + 1, mysteryHalf + 2]) out.add((turn + step) % mysteryCount);
  }
  return [...out].sort((x, y) => x - y);
}

export function buildNameplate(facts: FactStore, id: string, seed: string, mystery: MysterySet, options: ListOptions & { clues?: FactStore } = {}): NameplateSet {
  const leagues = options.leagues ?? LEAGUES;
  // Clues describe the whole career on file, even when the player was chosen from a few seasons.
  const clueFacts = options.clues ?? facts;
  const leaders = seasonLeaders(clueFacts);
  const careers = new Map<string, FactRecord[]>();
  if (options.clues) {
    for (const record of clueFacts.records) {
      const ref = playerRef(record.league, record.playerId);
      const list = careers.get(ref);
      if (list) list.push(record);
      else careers.set(ref, [record]);
    }
    for (const list of careers.values()) list.sort((x, y) => x.season - y.season);
  }
  const perLeague = Math.ceil(GAME_CYCLE / leagues.length);
  const chosen = new Map<number, NameplateEntry>();
  // No two nameplates in the list share a spelling, so a repeat is never a giveaway.
  const spellings = new Set<string>();

  for (const league of leagues) {
    const order = mystery.leagues[league].players.map((player) => player.id);
    const everyone = knownPlayers(facts, league);
    const known = everyone
      .slice(0, MYSTERY_PLAYERS + perLeague)
      // A surname that fits the tiles, and a name only one player in the league has.
      .filter((player) => plateAnswer(player.name) !== null && everyone.filter((other) => other.name === player.name).length === 1);
    const offsets = Array.from({ length: GAME_CYCLE }, (_, offset) => offset).filter((offset) => nameplateLeague(offset, leagues) === league);
    let placed: Map<number, string> | null = null;
    let fullest = new Map<number, string>();
    for (let attempt = 0; attempt < 500 && !placed; attempt += 1) {
      const rng = rngFor(seed, id, 'nameplate', league, attempt);
      const open = shuffled(known, rng);
      const trial = new Map<number, string>();
      const answers = new Set(spellings);
      for (const offset of offsets) {
        const barred = new Set(mysteryPlacesNear(offset, order.length).map((place) => order[place]));
        const at = open.findIndex((player) => !barred.has(player.id) && !answers.has(plateAnswer(player.name) as string));
        if (at === -1) break;
        const [player] = open.splice(at, 1) as [(typeof known)[number]];
        trial.set(offset, player.id);
        answers.add(plateAnswer(player.name) as string);
      }
      if (trial.size === offsets.length) placed = trial;
      else if (trial.size > fullest.size) fullest = trial;
    }
    if (!placed && options.shortAfter !== undefined) placed = fullest;
    if (!placed) throw new Error(`Nameplate: not enough well-known ${league.toUpperCase()} players with a surname of 4 to 8 letters.`);
    for (const [offset, playerId] of placed) {
      const player = known.find((entry) => entry.id === playerId) as (typeof known)[number];
      const career = careers.get(playerRef(league, player.id)) ?? player.records;
      chosen.set(offset, { ...mysteryPlayer(league, player.id, career, leaders), league, answer: plateAnswer(player.name) as string });
      spellings.add(plateAnswer(player.name) as string);
    }
  }
  // The list runs up to the first day that could not be filled.
  const entries: NameplateEntry[] = [];
  for (let offset = 0; offset < GAME_CYCLE && chosen.has(offset); offset += 1) entries.push(chosen.get(offset) as NameplateEntry);
  if (entries.length < GAME_CYCLE && !shortOk(options, entries.length)) throw new Error(`Nameplate: only ${entries.length} days could be filled.`);
  return { v: 1, id, sources: sourceRefs(clueFacts), entries };
}

// ------------------------------------------------------------------ bundle

export function buildGames(facts: FactStore, id: string, seed: string, mystery: MysterySet, options: ListOptions & { clues?: FactStore } = {}): GamesBundle {
  const pool = new Pool(facts);
  const cuts = buildCuts(facts, pool, id, seed, options);
  return {
    cuts,
    squads: buildSquads(facts, pool, id, seed, cuts, options),
    rank: buildRank(pool, id, seed, cuts, options),
    bust: buildBust(pool, id, seed, cuts, options),
    nameplate: buildNameplate(facts, id, seed, mystery, options),
  };
}

/** One board, grid, puzzle or entry per line: readable, and small diffs. */
export function serializeGames(bundle: GamesBundle): Record<keyof GamesBundle, string> {
  const lines = (items: unknown[], indent: string): string => items.map((item) => `${indent}${JSON.stringify(item)}`).join(',\n');
  const head = (id: string, sources?: unknown): string => `{\n  "v": 1,\n  "id": ${JSON.stringify(id)},${sources ? `\n  "sources": ${JSON.stringify(sources)},` : ''}`;
  const { cuts, squads, rank, bust, nameplate } = bundle;
  const names = Object.entries(cuts.names).map(([league, list]) => `    ${JSON.stringify(league)}: ${JSON.stringify(list)}`).join(',\n');
  const order = Object.entries(cuts.order).map(([slot, list]) => `    ${JSON.stringify(slot)}: ${JSON.stringify(list)}`).join(',\n');
  return {
    cuts: `${head(cuts.id, cuts.sources)}\n  "names": {\n${names}\n  },\n  "boards": [\n${lines(cuts.boards, '    ')}\n  ],\n  "order": {\n${order}\n  }\n}\n`,
    squads: `${head(squads.id)}\n  "puzzles": [\n${lines(squads.puzzles, '    ')}\n  ]\n}\n`,
    rank: `${head(rank.id, rank.sources)}\n  "puzzles": [\n${lines(rank.puzzles, '    ')}\n  ]\n}\n`,
    bust: `${head(bust.id, bust.sources)}\n  "puzzles": [\n${lines(bust.puzzles, '    ')}\n  ]\n}\n`,
    nameplate: `${head(nameplate.id, nameplate.sources)}\n  "entries": [\n${lines(nameplate.entries, '    ')}\n  ]\n}\n`,
  };
}

// ------------------------------------------------------------------ checks

export interface GamesIssue {
  where: string;
  rule: string;
  detail: string;
}

/**
 * Every rule for a published set of daily games. `facts` must already be cut
 * down to the seasons the version was built from.
 */
export function checkGames(bundle: GamesBundle, facts: FactStore, mystery: MysterySet): GamesIssue[] {
  const issues: GamesIssue[] = [];
  const add = (where: string, rule: string, detail: string): void => void issues.push({ where, rule, detail });
  const pool = new Pool(facts);
  const { cuts, squads, rank, bust, nameplate } = bundle;

  // ---- Deep Cuts: the name lists and every board are exactly what the records say
  for (const league of LEAGUES) {
    const expected = [...new Set(facts.records.filter((record) => record.league === league).map((record) => record.player))].sort(byText);
    if (JSON.stringify(cuts.names?.[league]) !== JSON.stringify(expected)) add(`cuts ${league}`, 'names', 'the list of names differs from the fact records');
    const own = cuts.order?.[league] ?? [];
    if (own.length !== GAME_CYCLE) add(`cuts ${league}`, 'order', `needs ${GAME_CYCLE} days, has ${own.length}`);
    own.forEach((at, day) => {
      const board = cuts.boards[at];
      if (!board || board.league !== league) add(`cuts ${league} day ${day + 1}`, 'order', 'does not point at a board of this league');
    });
  }
  const seenBoards = new Set<string>();
  cuts.boards.forEach((board, i) => {
    const at = `cuts board ${i + 1} (${board.league} ${board.stat} ${board.seasonLabel})`;
    const key = boardKey(board.league, board.stat, board.season);
    if (seenBoards.has(key)) add(at, 'boards', 'listed twice');
    seenBoards.add(key);
    const rows = seasonRows(pool, board.league, board.stat, board.season);
    const names = cuts.names?.[board.league] ?? [];
    const expected = rows.map((row) => [names.indexOf(row.player), row.value]);
    if (rows.length === 0) add(at, 'source completeness', 'no fact records for this season and stat');
    else if (JSON.stringify(expected) !== JSON.stringify(board.rows)) add(at, 'value', 'rows differ from the fact records');
    else if (!boardIsWhole(rows.map((row) => row.value))) add(at, 'whole board', 'someone level with tenth place may be missing from the records');
    const first = rows[0];
    if (first && (first.seasonLabel !== board.seasonLabel || first.source !== board.source || (first.seasonNote ?? '') !== (board.seasonNote ?? ''))) add(at, 'season', 'season label, note or source differs from the fact records');
    if (!cuts.sources[board.source]) add(at, 'source', 'source is not described in the file');
    if (!cuts.order?.[board.league]?.some((index) => index === i)) add(at, 'order', 'never comes up');
  });

  // ---- Squads: every grid has exactly one solution, and every label is true
  const world = squadWorld(facts, pool);
  if (squads.puzzles.length !== GAME_CYCLE) add('squads', 'days', `needs ${GAME_CYCLE} grids, has ${squads.puzzles.length}`);
  squads.puzzles.forEach((puzzle, day) => {
    const at = `squads day ${day + 1}`;
    if (puzzle.scope !== squadScope(day)) add(at, 'scope', `should be a ${squadScope(day)} grid`);
    for (const problem of squadProblems(puzzle, world)) add(at, 'one solution', problem);
    const shown = cutsBoardsOn(cuts, day);
    for (const key of squadBoards(puzzle)) if (shown.has(key)) add(at, 'same-day giveaway', `shares the leaderboard ${key} with Deep Cuts`);
  });

  // ---- Blind Rank and Bust: every card is a fact record, and nothing overlaps Deep Cuts that day
  const cardProblems = (where: string, league: League, stat: string, source: string, cards: readonly StatCard[], day: number, count: number): void => {
    if (cards.length !== count) add(where, 'cards', `needs ${count} cards, has ${cards.length}`);
    if (new Set(cards.map((card) => card.id)).size !== cards.length) add(where, 'cards', 'a player appears twice');
    if (new Set(cards.map((card) => card.value)).size !== cards.length) add(where, 'cards', 'two cards have the same total');
    const shown = cutsBoardsOn(cuts, day);
    for (const card of cards) {
      const record = facts.byKey.get(`${league}|${stat}|regular|${card.season}|${card.id}`);
      if (!record) {
        add(where, 'source completeness', `no fact record for ${card.name} ${card.seasonLabel}`);
        continue;
      }
      if (record.value !== card.value) add(where, 'value', `${card.name} shows ${card.value}, the fact record says ${record.value}`);
      if (record.player !== card.name || record.seasonLabel !== card.seasonLabel || (record.seasonNote ?? '') !== (card.note ?? '')) add(where, 'name', `${card.name} ${card.seasonLabel} differs from the fact record`);
      if (record.source !== source) add(where, 'source', 'cites a different source than its facts');
      if (shown.has(boardKey(league, stat, card.season))) add(where, 'same-day giveaway', `${card.name} ${card.seasonLabel} is on a Deep Cuts board that day`);
    }
  };
  if (rank.puzzles.length !== GAME_CYCLE) add('rank', 'days', `needs ${GAME_CYCLE} puzzles, has ${rank.puzzles.length}`);
  const rankFacts = new Set<string>();
  rank.puzzles.forEach((puzzle, day) => {
    const at = `rank day ${day + 1}`;
    const expected = rankSubject(day);
    if (puzzle.league !== expected.league || puzzle.stat !== expected.stat) add(at, 'rotation', `should be ${expected.league} ${expected.stat}`);
    cardProblems(at, puzzle.league, puzzle.stat, puzzle.source, puzzle.cards, day, RANK_CARDS);
    if (!rank.sources[puzzle.source]) add(at, 'source', 'source is not described in the file');
    if (isSorted(puzzle.cards.map((card) => card.value))) add(at, 'deal', 'the cards are dealt already in order');
    const sorted = puzzle.cards.map((card) => card.value).sort((x, y) => x - y);
    sorted.forEach((value, i) => {
      if (i > 0 && value - (sorted[i - 1] as number) < clearGap(puzzle.league, puzzle.stat, value)) add(at, 'clear order', `${sorted[i - 1]} and ${value} are too close to call`);
    });
    for (const card of puzzle.cards) {
      const key = `${puzzle.league}|${puzzle.stat}|${card.season}|${card.id}`;
      if (rankFacts.has(key)) add(at, 'fact reuse', `${card.name} ${card.seasonLabel} is used twice in the list`);
      rankFacts.add(key);
    }
  });
  if (bust.puzzles.length !== GAME_CYCLE) add('bust', 'days', `needs ${GAME_CYCLE} puzzles, has ${bust.puzzles.length}`);
  const bustFacts = new Set<string>();
  bust.puzzles.forEach((puzzle, day) => {
    const at = `bust day ${day + 1}`;
    const expected = bustSubject(day);
    if (puzzle.league !== expected.league || puzzle.stat !== expected.stat) add(at, 'rotation', `should be ${expected.league} ${expected.stat}`);
    cardProblems(at, puzzle.league, puzzle.stat, puzzle.source, puzzle.cards, day, BUST_CARDS);
    if (!bust.sources[puzzle.source]) add(at, 'source', 'source is not described in the file');
    if (bestBust(puzzle) !== puzzle.target) add(at, 'reachable target', `the best possible total is ${bestBust(puzzle)}, the target is ${puzzle.target}`);
    for (const card of puzzle.cards) {
      const key = `${puzzle.league}|${puzzle.stat}|${card.season}|${card.id}`;
      if (bustFacts.has(key)) add(at, 'fact reuse', `${card.name} ${card.seasonLabel} is used twice in the list`);
      bustFacts.add(key);
    }
  });

  // ---- Nameplate: clues are what the records say, and the player is never the day's mystery player
  const leaders = seasonLeaders(facts);
  if (nameplate.entries.length !== GAME_CYCLE) add('nameplate', 'days', `needs ${GAME_CYCLE} entries, has ${nameplate.entries.length}`);
  const answers = new Set<string>();
  nameplate.entries.forEach((entry, day) => {
    const at = `nameplate day ${day + 1} (${entry.name})`;
    if (entry.league !== nameplateLeague(day)) add(at, 'rotation', `should be a ${nameplateLeague(day)} player`);
    const records = facts.records.filter((record) => record.league === entry.league && record.playerId === entry.id);
    if (records.length === 0) {
      add(at, 'source completeness', 'no fact records for this player');
      return;
    }
    const expected: NameplateEntry = { ...mysteryPlayer(entry.league, entry.id, records, leaders), league: entry.league, answer: plateAnswer((records[0] as FactRecord).player) ?? '' };
    if (JSON.stringify(expected) !== JSON.stringify(entry)) add(at, 'clues', 'answer or clues differ from what the fact records say');
    if (plateAnswer(entry.name) === null) add(at, 'answer', 'the surname does not make a fair nameplate');
    if (entry.teams.length === 0) add(at, 'clues', 'no team is known');
    if (answers.has(entry.answer)) add(at, 'answer', 'the same spelling is used twice');
    answers.add(entry.answer);
    if (!nameplate.sources[entry.source]) add(at, 'source', 'source is not described in the file');
    const order = mystery.leagues[entry.league]?.players ?? [];
    for (const place of mysteryPlacesNear(day, order.length)) {
      if (order[place]?.id === entry.id) add(at, 'same-day giveaway', 'could be the Mystery Player on the same day');
    }
  });
  return issues;
}
