import { LEAGUES, LEAGUE_INFO, MECHANICS, STATS, type League, type Mechanic } from '../../src/shared/catalog';
import { correctChoice, problemsWith } from '../../src/shared/evaluate';
import { initialsOf, type ArcadePool, type ExtrasFile, type MysteryLeague, type MysteryPlayer, type MysterySet, type PartySet, type PartyWord, type TeamsNote } from '../../src/shared/extras';
import { PACKS, PACK_SETS, PACK_SET_SIZE, packSets } from '../../src/shared/packs';
import { canonicalKey, factKeysOf, keyOf, subjectsOf } from '../../src/shared/keys';
import { rngFor, shuffled, weightedIndex } from '../../src/shared/rng';
import type { Question } from '../../src/shared/types';
import { factProblems, indexFacts, placeProblems, recordKey, type FactRecord, type FactStore } from './facts';
import { buildGames, checkGames, serializeGames, type GamesBundle } from './games';
import { Pool, buildClosest, buildLine, buildMore, comparable, relativeGap, sourceRefs } from './generate';
import { playerRef } from './ledger';
import { CURRENT_TEAMS, nflTeamName, nhlTeamName } from './teams';
import { TUNING } from './tuning';

/**
 * Everything outside the four daily rounds runs on prebuilt files, generated
 * from the same fact records as the daily lineups. Three are built here:
 *
 *   arcade.json   questions for Sudden Death and Blitz (and the themed packs)
 *   mystery.json  the players behind Mystery Player, with their clues
 *   party.json    the word list for Imposter
 *
 * and five more, one per daily game, in games.ts. Together they are one
 * version: published together, never changed afterwards.
 *
 * Nothing in them is written by hand except team names and the short list of
 * sports terms for the party mode, which are words, not statistics.
 */

export const ARCADE_QUOTA: Record<Mechanic, number> = { more: 105, line: 70, closest: 35 };
/** One per day of a cycle, so the daily mystery player never comes round twice inside it. */
export const MYSTERY_PLAYERS = 90;
export const PARTY_PLAYERS = 40;
/** No player appears more often than this in the arcade pool. */
export const ARCADE_PLAYER_CAP = 4;

export interface ExtrasBundle extends GamesBundle {
  arcade: ArcadePool;
  mystery: MysterySet;
  party: PartySet;
  /** Latest season per league the bundle was built from. */
  through: Record<League, number>;
}

export interface ExtrasInput {
  facts: FactStore;
  /** Meanings already used by daily lineups. The arcade pool never repeats one. */
  usedKeys: ReadonlySet<string>;
  id: string;
  seed: string;
  /** Build from seasons up to these (inclusive). Default: everything in the facts. */
  through?: Record<League, number>;
}

function latestSeasons(facts: FactStore): Record<League, number> {
  const out = { nhl: 0, nba: 0, nfl: 0 } as Record<League, number>;
  for (const record of facts.records) out[record.league] = Math.max(out[record.league], record.season);
  return out;
}

function restrict(facts: FactStore, through: Record<League, number>): FactStore {
  const records = facts.records.filter((record) => record.season <= through[record.league]);
  return { records, byKey: indexFacts(records), sources: facts.sources };
}

// ------------------------------------------------------------------ arcade

function buildArcade(facts: FactStore, usedKeys: ReadonlySet<string>, id: string, seed: string): ArcadePool {
  const pool = new Pool(facts);
  const questions: Question[] = [];
  const poolKeys = new Set<string>();
  const poolFacts = new Set<string>();
  const appearances = new Map<string, number>();

  const free = (record: FactRecord): boolean =>
    !poolFacts.has(recordKey(record)) && (appearances.get(playerRef(record.league, record.playerId)) ?? 0) < ARCADE_PLAYER_CAP;

  for (const league of LEAGUES) {
    for (const mechanic of MECHANICS) {
      const quota = ARCADE_QUOTA[mechanic];
      const choices = mechanic === 'closest' ? 3 : 2;
      // An even spread of correct positions, in a shuffled order.
      const targets = shuffled(
        Array.from({ length: quota }, (_, i) => i % choices),
        rngFor(seed, id, 'arcade-targets', league, mechanic),
      );

      for (let i = 0; i < quota; i += 1) {
        const stat = STATS[league][i % 3]!.key;
        const era = Math.floor(i / 3) % 3;
        const label = `${seed}|${id}|arcade|${league}|${mechanic}|${i}`;
        const rng = rngFor(label, 'pick');
        const all = (pool.byLeagueStat.get(`${league}|${stat}`) ?? []).filter(free);
        const band = pool.band(league, stat);

        let picked: { question: Question; records: FactRecord[] } | null = null;
        // Preferred era and answer position first; widen only if that leaves nothing.
        attempts: for (const target of [targets[i] as number, ...Array.from({ length: choices }, (_, t) => t).filter((t) => t !== targets[i])]) {
          for (const matchEra of [true, false]) {
            const records = matchEra ? all.filter((record) => pool.era(record) === era) : all;
            const candidates: Array<{ question: Question; records: FactRecord[]; weight: number }> = [];
            if (mechanic === 'more') {
              const bySeason = new Map<number, FactRecord[]>();
              for (const record of records) {
                const group = bySeason.get(record.season);
                if (group) group.push(record);
                else bySeason.set(record.season, [record]);
              }
              for (const group of bySeason.values()) {
                for (let a = 0; a < group.length; a += 1) {
                  for (let b = a + 1; b < group.length; b += 1) {
                    const x = group[a] as FactRecord;
                    const y = group[b] as FactRecord;
                    if (!comparable(x, y)) continue;
                    const key = canonicalKey(x.league, x.stat, x.scope, x.season, [x.playerId, y.playerId]);
                    if (usedKeys.has(key) || poolKeys.has(key)) continue;
                    const [larger, smaller] = x.value > y.value ? [x, y] : [y, x];
                    const question = buildMore(larger, smaller, target);
                    if (!question) continue;
                    // Arcade leans toward clearer calls than the daily rounds: these are read at speed.
                    const gap = relativeGap(x, y);
                    const clarity = gap >= 0.04 ? 1 : 0.35;
                    candidates.push({ question, records: [x, y], weight: pool.weight(x) * pool.weight(y) * clarity });
                  }
                }
              }
            } else {
              for (const record of records) {
                const key = recordKey(record);
                if (usedKeys.has(key) || poolKeys.has(key)) continue;
                const question = mechanic === 'line' ? buildLine(record, target, band, label) : buildClosest(record, target, band, label);
                if (question) candidates.push({ question, records: [record], weight: pool.weight(record) });
              }
            }
            const at = weightedIndex(candidates.map((candidate) => candidate.weight), rng);
            if (at !== -1) {
              picked = candidates[at] as { question: Question; records: FactRecord[] };
              break attempts;
            }
          }
        }
        if (!picked) {
          throw new Error(
            `Not enough content for the arcade pool: ${league.toUpperCase()} ${stat} (${mechanic}), question ${i + 1} of ${quota}. ` +
              'Import more seasons, keep more players per season (POOL_DEPTH), or lower ARCADE_QUOTA in scripts/lib/extras.ts.',
          );
        }

        const number = String(questions.length + 1).padStart(3, '0');
        const question = { ...picked.question, id: `arcade:${id}:${number}` } as Question;
        questions.push(question);
        poolKeys.add(question.key);
        for (const record of picked.records) {
          poolFacts.add(recordKey(record));
          const ref = playerRef(record.league, record.playerId);
          appearances.set(ref, (appearances.get(ref) ?? 0) + 1);
        }
      }
    }
  }
  return { v: 1, id, sources: sourceRefs(facts), questions };
}

// ------------------------------------------------------------------ mystery

export const POSITION_NAMES: Record<League, Record<string, string>> = {
  nhl: { F: 'Forward', D: 'Defenseman' },
  nba: { G: 'Guard', F: 'Forward', C: 'Center' },
  nfl: { QB: 'Quarterback', RB: 'Running back', WR: 'Wide receiver', TE: 'Tight end' },
};

/** Which stat decides a player's "best season" when he finished equally high in more than one. */
const HEADLINE_STATS: Record<League, readonly string[]> = {
  nhl: ['points', 'goals', 'assists'],
  nba: ['points', 'assists', 'threes'],
  nfl: ['passing_yards', 'rushing_yards', 'receiving_tds'],
};

/** The role a player held most often; ties go to the most recent season. */
export function mainRole(records: readonly FactRecord[]): string {
  const counts = new Map<string, { count: number; latest: number }>();
  for (const record of records) {
    const seen = counts.get(record.role) ?? { count: 0, latest: 0 };
    counts.set(record.role, { count: seen.count + 1, latest: Math.max(seen.latest, record.season) });
  }
  return [...counts.entries()].sort((x, y) => y[1].count - x[1].count || y[1].latest - x[1].latest)[0]?.[0] ?? '';
}

/** The league's players, best known first. The order is the basis for both the mystery list and the party words. */
export function knownPlayers(facts: FactStore, league: League): Array<{ id: string; name: string; records: FactRecord[] }> {
  const pool = new Pool(facts);
  const byPlayer = new Map<string, FactRecord[]>();
  for (const record of facts.records) {
    if (record.league !== league) continue;
    const list = byPlayer.get(record.playerId);
    if (list) list.push(record);
    else byPlayer.set(record.playerId, [record]);
  }
  return [...byPlayer.entries()]
    .map(([id, records]) => ({
      id,
      name: (records[0] as FactRecord).player,
      records: records.sort((x, y) => x.season - y.season),
      familiar: pool.familiarity.get(playerRef(league, id)) ?? 0,
    }))
    .filter((player) => POSITION_NAMES[league][mainRole(player.records)] !== undefined)
    .sort((x, y) => y.familiar - x.familiar || y.records.length - x.records.length || x.name.localeCompare(y.name))
    .map(({ id, name, records }) => ({ id, name, records }));
}

export function seasonLeaders(facts: FactStore): Map<string, number> {
  const best = new Map<string, number>();
  for (const record of facts.records) {
    const key = `${record.league}|${record.stat}|${record.season}`;
    best.set(key, Math.max(best.get(key) ?? 0, record.value));
  }
  return best;
}

export function mysteryPlayer(league: League, id: string, records: readonly FactRecord[], leaders: Map<string, number>): MysteryPlayer {
  const sorted = [...records].sort((x, y) => x.season - y.season);
  const first = sorted[0] as FactRecord;
  const last = sorted.at(-1) as FactRecord;
  const statOrder = STATS[league].map((stat) => stat.key);

  const teams: string[] = [];
  let split = false;
  for (const record of sorted) {
    if (league === 'nfl') {
      if (record.endTeam && !teams.includes(nflTeamName(record.endTeam))) teams.push(nflTeamName(record.endTeam));
    } else if (league === 'nhl') {
      for (const code of record.teams ?? []) if (!teams.includes(nhlTeamName(code))) teams.push(nhlTeamName(code));
    } else if (record.combined) {
      split = true;
    } else {
      for (const name of record.teams ?? []) if (!teams.includes(name)) teams.push(name);
    }
  }
  const teamsNote: TeamsNote = league === 'nfl' ? 'season-end' : split ? 'some-split' : 'all';

  // Best season: his highest finish in any stat. Ties go to the league's headline stat, then the bigger total, then the later season.
  const headline = HEADLINE_STATS[league];
  const top = [...sorted].sort(
    (x, y) => x.rank - y.rank || headline.indexOf(x.stat) - headline.indexOf(y.stat) || y.value - x.value || y.season - x.season,
  )[0] as FactRecord;
  const line = sorted
    .filter((record) => record.season === top.season)
    .sort((x, y) => statOrder.indexOf(x.stat) - statOrder.indexOf(y.stat))
    .map((record) => ({ stat: record.stat, value: record.value }));

  const leads = statOrder
    .map((stat) => ({
      stat,
      times: sorted.filter((record) => record.stat === stat && record.value === leaders.get(`${league}|${stat}|${record.season}`)).length,
    }))
    .filter((entry) => entry.times > 0);

  return {
    id,
    name: first.player,
    initials: initialsOf(first.player),
    position: POSITION_NAMES[league][mainRole(sorted)] as string,
    first: first.seasonLabel,
    last: last.seasonLabel,
    seasons: new Set(sorted.map((record) => record.season)).size,
    teams,
    teamsNote,
    best: { season: top.seasonLabel, line },
    leads,
    source: first.source,
  };
}

function buildMystery(facts: FactStore, id: string, seed: string): MysterySet {
  const leaders = seasonLeaders(facts);
  const leagues = {} as Record<League, MysteryLeague>;
  for (const league of LEAGUES) {
    const known = knownPlayers(facts, league);
    if (known.length < MYSTERY_PLAYERS) throw new Error(`Only ${known.length} ${league.toUpperCase()} players available for Mystery Player; need ${MYSTERY_PLAYERS}.`);
    // The daily order is fixed here, so nobody repeats until everyone has had a turn.
    const players = shuffled(known.slice(0, MYSTERY_PLAYERS), rngFor(seed, id, 'mystery', league)).map((player) =>
      mysteryPlayer(league, player.id, player.records, leaders),
    );
    // Every name in the league can be typed as a guess. One entry per name: two different
    // people with one name could not be told apart, so neither may be the mystery.
    const idsByName = new Map<string, string[]>();
    for (const record of facts.records) {
      if (record.league !== league) continue;
      const ids = idsByName.get(record.player) ?? [];
      if (!ids.includes(record.playerId)) ids.push(record.playerId);
      idsByName.set(record.player, ids);
    }
    for (const player of players) {
      const ids = idsByName.get(player.name) ?? [];
      if (ids.length !== 1) throw new Error(`${league.toUpperCase()}: "${player.name}" is the name of ${ids.length} players, so it cannot be a mystery player.`);
    }
    leagues[league] = {
      names: [...idsByName.entries()]
        .map(([name, ids]) => ({ id: [...ids].sort()[0] as string, name }))
        .sort((x, y) => x.name.localeCompare(y.name)),
      players,
    };
  }
  return { v: 1, id, sources: sourceRefs(facts), leagues };
}

// ------------------------------------------------------------------ party

/** Sports terms for the party mode. Words to talk about, with the sport as the imposter's hint. */
const TALK: Array<[string, string[]]> = [
  ['Hockey', ['Hat trick', 'Power play', 'Penalty box', 'Zamboni', 'Slap shot', 'Faceoff', 'Breakaway', 'Empty net', 'Goalie mask', 'Blue line', 'Shootout', 'Body check']],
  ['Basketball', ['Slam dunk', 'Three-pointer', 'Free throw', 'Alley-oop', 'Buzzer beater', 'Triple-double', 'Fast break', 'Shot clock', 'Rebound', 'Layup', 'Sixth man', 'Jump ball']],
  ['Football', ['Touchdown', 'Field goal', 'Hail Mary', 'End zone', 'Interception', 'Fumble', 'First down', 'Kickoff', 'Onside kick', 'Two-minute warning', 'Quarterback sneak', 'Goal line']],
  ['Game day', ['Halftime', 'Instant replay', 'Trade deadline', 'Rookie', 'Playoffs', 'Mascot', 'Draft pick', 'Referee', 'Overtime', 'Home crowd', 'Jersey number', 'Locker room']],
];

function buildParty(facts: FactStore, id: string): PartySet {
  const words: PartyWord[] = [];
  for (const league of LEAGUES) {
    const name = LEAGUE_INFO[league].name;
    for (const player of knownPlayers(facts, league).slice(0, PARTY_PLAYERS)) {
      const position = POSITION_NAMES[league][mainRole(player.records)] as string;
      words.push({ word: player.name, hint: `${name} ${position.toLowerCase()}`, group: league });
    }
  }
  for (const league of LEAGUES) {
    for (const team of CURRENT_TEAMS[league]) words.push({ word: team, hint: `${LEAGUE_INFO[league].name} team`, group: 'teams' });
  }
  for (const [hint, terms] of TALK) for (const term of terms) words.push({ word: term, hint, group: 'talk' });
  return { v: 1, id, words };
}

// ------------------------------------------------------------------ bundle

export function buildExtras(input: ExtrasInput): ExtrasBundle {
  const through = input.through ?? latestSeasons(input.facts);
  const facts = restrict(input.facts, through);
  const mystery = buildMystery(facts, input.id, input.seed);
  return {
    arcade: buildArcade(facts, input.usedKeys, input.id, input.seed),
    mystery,
    party: buildParty(facts, input.id),
    ...buildGames(facts, input.id, input.seed, mystery),
    through,
  };
}

/** One question, player or word per line: readable, and small diffs. */
export function serializeExtras(bundle: ExtrasBundle): Record<ExtrasFile, string> {
  const lines = (items: unknown[], indent: string): string => items.map((item) => `${indent}${JSON.stringify(item)}`).join(',\n');
  const { arcade, mystery, party } = bundle;
  const arcadeText = `{\n  "v": 1,\n  "id": ${JSON.stringify(arcade.id)},\n  "sources": ${JSON.stringify(arcade.sources)},\n  "questions": [\n${lines(arcade.questions, '    ')}\n  ]\n}\n`;
  const leagues = LEAGUES.map((league) => {
    const data = mystery.leagues[league];
    return `    ${JSON.stringify(league)}: {\n      "names": [\n${lines(data.names, '        ')}\n      ],\n      "players": [\n${lines(data.players, '        ')}\n      ]\n    }`;
  }).join(',\n');
  const mysteryText = `{\n  "v": 1,\n  "id": ${JSON.stringify(mystery.id)},\n  "sources": ${JSON.stringify(mystery.sources)},\n  "leagues": {\n${leagues}\n  }\n}\n`;
  const partyText = `{\n  "v": 1,\n  "id": ${JSON.stringify(party.id)},\n  "words": [\n${lines(party.words, '    ')}\n  ]\n}\n`;
  return { arcade: arcadeText, mystery: mysteryText, party: partyText, ...serializeGames(bundle) };
}

// ------------------------------------------------------------------ checks

export interface ExtrasIssue {
  where: string;
  rule: string;
  detail: string;
}

/**
 * Every rule for a published extras version. `dailyKeys` are the meanings
 * used by daily lineups; `through` is the season range the version was built from.
 */
export function checkExtras(
  bundle: Omit<ExtrasBundle, 'through'>,
  facts: FactStore,
  dailyKeys: ReadonlySet<string>,
  through: Record<League, number>,
): ExtrasIssue[] {
  const issues: ExtrasIssue[] = [];
  const add = (where: string, rule: string, detail: string): void => void issues.push({ where, rule, detail });
  const scoped = restrict(facts, through);

  // ---- arcade: the same standard as a daily question, plus pool-wide uniqueness
  const { arcade } = bundle;
  const keys = new Set<string>();
  const usedFacts = new Set<string>();
  const ids = new Set<string>();
  const appearances = new Map<string, number>();
  for (const question of arcade.questions) {
    const at = question.id;
    if (ids.has(at)) add(at, 'id', 'repeated id');
    ids.add(at);
    for (const problem of problemsWith(question)) add(at, 'unique correct answer', problem);
    let key = '';
    try {
      key = keyOf(question);
    } catch {
      add(at, 'canonical key', 'cannot build a canonical key');
      continue;
    }
    if (key !== question.key) add(at, 'canonical key', `stored key ${question.key} should be ${key}`);
    if (keys.has(key)) add(at, 'semantic duplicate', `meaning repeats inside the pool: ${key}`);
    if (dailyKeys.has(key)) add(at, 'semantic duplicate', `same meaning as a daily question: ${key}`);
    keys.add(key);
    if (!arcade.sources[question.source]) add(at, 'source', `source "${question.source}" is not described in the file`);

    const records: FactRecord[] = [];
    const factKeys = factKeysOf(question);
    subjectsOf(question).forEach((subject, i) => {
      const factKey = factKeys[i] as string;
      if (usedFacts.has(factKey)) add(at, 'fact reuse', `${subject.name}'s total is used twice in the pool`);
      usedFacts.add(factKey);
      const ref = `${question.league}:${subject.id}`;
      appearances.set(ref, (appearances.get(ref) ?? 0) + 1);
      const record = facts.byKey.get(factKey);
      if (!record) {
        add(at, 'source completeness', `no fact record for ${subject.name}`);
        return;
      }
      records.push(record);
      for (const problem of factProblems(record, facts.sources)) add(at, 'source completeness', `${subject.name}: ${problem}`);
      if (record.value !== subject.value) add(at, 'value', `${subject.name} shows ${subject.value}, the fact record says ${record.value}`);
      if (record.player !== subject.name) add(at, 'name', `"${subject.name}" should be "${record.player}"`);
      if (record.source !== question.source) add(at, 'source', 'question cites a different source than its fact');
      for (const problem of placeProblems(subject, record, facts)) add(at, 'place', `${subject.name}: ${problem}`);
    });
    if (question.mechanic === 'more' && records.length === 2) {
      const [x, y] = records as [FactRecord, FactRecord];
      if (!x.role || x.role !== y.role || x.role === 'unknown') add(at, 'comparable roles', `${x.player} and ${y.player} are not the same role`);
      const high = Math.max(x.value, y.value);
      if ((high - Math.min(x.value, y.value)) / high > TUNING.moreMaxGap + 1e-9) add(at, 'close call', 'totals are further apart than the allowed gap');
    }
  }
  for (const [ref, count] of appearances) {
    if (count > ARCADE_PLAYER_CAP) add(ref, 'player spread', `appears ${count} times in the pool (limit ${ARCADE_PLAYER_CAP})`);
  }
  for (const league of LEAGUES) {
    for (const mechanic of MECHANICS) {
      const own = arcade.questions.filter((question) => question.league === league && question.mechanic === mechanic);
      if (own.length === 0) add(`${league} ${mechanic}`, 'coverage', 'no questions');
      const choices = mechanic === 'closest' ? 3 : 2;
      const counts = Array.from({ length: choices }, (_, choice) => own.filter((question) => correctChoice(question) === choice).length);
      if (Math.max(...counts) - Math.min(...counts) > 2) add(`${league} ${mechanic}`, 'answer balance', `correct positions are uneven: ${counts.join(', ')}`);
    }
  }

  // ---- themed packs are rules over this pool: each must fill all of its sets, with no player twice in a set
  for (const pack of PACKS) {
    const sets = packSets(arcade.questions, arcade.id, pack);
    if (sets.length < PACK_SETS) add(`pack ${pack.id}`, 'pack supply', `the pool fills ${sets.length} of ${PACK_SETS} sets`);
    sets.forEach((set, at) => {
      const players = set.flatMap((question) => subjectsOf(question).map((subject) => `${question.league}:${subject.id}`));
      if (set.length !== PACK_SET_SIZE || new Set(players).size !== players.length) add(`pack ${pack.id} set ${at + 1}`, 'pack set', 'a set must have the full number of questions and no player twice');
    });
    if (PACKS.filter((other) => other.weekday === pack.weekday).length !== 1) add(`pack ${pack.id}`, 'pack weekday', 'each weekday must have exactly one pack');
  }
  if (PACKS.length !== 7) add('packs', 'pack weekday', `there are ${PACKS.length} packs for 7 weekdays`);

  // ---- mystery: every clue must be exactly what the fact records say
  const leaders = seasonLeaders(scoped);
  for (const league of LEAGUES) {
    const data = bundle.mystery.leagues[league];
    if (!data) {
      add(league, 'mystery', 'league is missing');
      continue;
    }
    const byPlayer = new Map<string, FactRecord[]>();
    for (const record of scoped.records) {
      if (record.league !== league) continue;
      const list = byPlayer.get(record.playerId);
      if (list) list.push(record);
      else byPlayer.set(record.playerId, [record]);
    }
    const guessable = new Map(data.names.map((entry) => [entry.id, entry.name]));
    const seenNames = new Set<string>();
    for (const player of data.players) {
      const at = `mystery ${league} ${player.name}`;
      const records = byPlayer.get(player.id);
      if (!records) {
        add(at, 'source completeness', 'no fact records for this player');
        continue;
      }
      const expected = mysteryPlayer(league, player.id, records, leaders);
      if (JSON.stringify(expected) !== JSON.stringify(player)) add(at, 'clues', 'clues differ from what the fact records say');
      if (guessable.get(player.id) !== player.name) add(at, 'guess list', 'the answer cannot be typed as a guess');
      if (seenNames.has(player.name)) add(at, 'mystery', 'listed twice');
      seenNames.add(player.name);
      if (!bundle.mystery.sources[player.source]) add(at, 'source', 'source is not described in the file');
      if (player.teams.length === 0) add(at, 'clues', 'no team is known');
    }
    const listed = new Set<string>();
    for (const entry of data.names) {
      const records = byPlayer.get(entry.id);
      if (!records || (records[0] as FactRecord).player !== entry.name) add(`mystery ${league} ${entry.name}`, 'guess list', 'name does not match the fact records');
      if (listed.has(entry.name)) add(`mystery ${league} ${entry.name}`, 'guess list', 'name is listed twice');
      listed.add(entry.name);
    }
  }

  // ---- party: words and hints are present, distinct and never give the word away
  const seenWords = new Set<string>();
  for (const entry of bundle.party.words) {
    const at = `party ${entry.word}`;
    if (!entry.word || !entry.hint || !entry.group) add(at, 'party', 'word, hint and group are all required');
    if (seenWords.has(entry.word.toLowerCase())) add(at, 'party', 'word is listed twice');
    seenWords.add(entry.word.toLowerCase());
    if (entry.hint.toLowerCase().includes(entry.word.toLowerCase()) || entry.word.toLowerCase().includes(entry.hint.toLowerCase())) {
      add(at, 'party', `the hint "${entry.hint}" gives the word away`);
    }
    if (isLeagueGroup(entry.group)) {
      const known = scoped.records.some((record) => record.league === entry.group && record.player === entry.word);
      if (!known) add(at, 'party', 'player is not in the fact records');
    }
  }

  // ---- the five daily games
  for (const issue of checkGames(bundle, scoped, bundle.mystery)) add(issue.where, issue.rule, issue.detail);
  return issues;
}

function isLeagueGroup(group: string): group is League {
  return (LEAGUES as readonly string[]).includes(group);
}
