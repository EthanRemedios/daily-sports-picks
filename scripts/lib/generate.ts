import { boardKey } from '../../src/shared/games';
import { NOTHING_RESERVED, type Reserved } from './reserve';
import { ROUNDS, type League, type RoundId } from '../../src/shared/catalog';
import { addDays, daysBetween, isDay } from '../../src/shared/dates';
import { correctChoice, distances, problemsWith } from '../../src/shared/evaluate';
import { canonicalKey } from '../../src/shared/keys';
import type { ClosestQuestion, DayManifest, LineQuestion, MoreQuestion, Question, SourceRef, Subject } from '../../src/shared/types';
import { recordKey, standings, type FactRecord, type FactStore, type Standing } from './facts';
import { History, playerRef, type Ledger } from './ledger';
import { eraOfSeason, planDay, type Slot } from './rotation';
import { rngFor, unitFor, weightedIndex } from '../../src/shared/rng';
import { TUNING, familiarity, rankWeight, tuningFor } from './tuning';

/**
 * Builds whole days of questions from fact records.
 *
 * Hard rules (never relaxed; generation fails with a shortage report instead):
 *   - a canonical key is used once, ever
 *   - a player's season/stat fact appears at most once per day
 *   - a player appears at most once per day
 *   - a matchup rests for TUNING.matchupCooldownDays after it is used
 *   - every question has exactly one correct choice, computed from the records
 *
 * Preferences (relaxed in a fixed order and reported when they are):
 *   - the era and answer position the rotation planned for the slot
 *   - a different season for each of a league's questions that day
 */

export interface Blocklist {
  /** `${league}:${playerId}` — never ask about this player. */
  players: string[];
  /** Fact keys — never use this single total. */
  facts: string[];
  /** Canonical question keys — never ask this exact question. */
  keys: string[];
}

export const EMPTY_BLOCKLIST: Blocklist = { players: [], facts: [], keys: [] };

export interface GenerateInput {
  facts: FactStore;
  ledger: Ledger;
  blocklist?: Blocklist;
  /** What each date's other games show (see reserve.ts). The rounds of that date keep clear of it. */
  reserved?: (day: string) => Reserved;
  seed: string;
  /** New dates, ascending and consecutive, all after the last published date. */
  days: string[];
}

export interface Relaxation {
  day: string;
  slot: string;
  what: string;
}

export interface GenerateResult {
  manifests: DayManifest[];
  relaxations: Relaxation[];
}

export interface ShortageStage {
  label: string;
  remaining: number;
}

export class ShortageError extends Error {
  constructor(
    readonly day: string,
    readonly slot: Slot,
    readonly stages: ShortageStage[],
  ) {
    super(ShortageError.describe(day, slot, stages));
    this.name = 'ShortageError';
  }

  static describe(day: string, slot: Slot, stages: ShortageStage[]): string {
    const what = `${slot.league.toUpperCase()} ${slot.stat} (${slot.mechanic})`;
    const lines = [
      `Not enough content to fill ${day} ${slot.round} question ${slot.index + 1}: ${what}.`,
      'Candidates left after each rule:',
      ...stages.map((stage) => `  ${String(stage.remaining).padStart(6)}  ${stage.label}`),
      'Nothing was written. To fix it, do one of:',
      `  - import more data for ${slot.league.toUpperCase()}: add a season in scripts/import/config.ts and run "npm run content:import"`,
      `  - keep more players per season: raise POOL_DEPTH.${slot.league}.${slot.stat} in scripts/import/config.ts and re-import`,
      '  - generate fewer days for now with --days',
      '  - remove entries from content/blocklist.json if the blocklist is the rule that emptied the list',
    ];
    return lines.join('\n');
  }
}

interface Candidate {
  weight: number;
  question: Question;
  records: FactRecord[];
}

export interface Band {
  low: number;
  high: number;
}

interface DayState {
  facts: Set<string>;
  players: Set<string>;
  seasons: Map<League, Set<number>>;
}

/**
 * Where each record finished that season, filled in whenever a Pool is built
 * over the records. Kept beside the records rather than passed through every
 * builder, so a question's subjects carry their place without the builders
 * needing to know how it is worked out.
 */
const STANDING = new WeakMap<FactRecord, Standing>();

/** The fact records, indexed the ways the generators need them. */
export class Pool {
  readonly byLeagueStat = new Map<string, FactRecord[]>();
  readonly bySeasonStat = new Map<string, FactRecord[]>();
  readonly seasons = new Map<League, number[]>();
  readonly bands = new Map<string, Band>();
  /** league:playerId -> 0..1, how recognizable the name is */
  readonly familiarity = new Map<string, number>();

  constructor(readonly store: FactStore) {
    const seasonSets = new Map<League, Set<number>>();
    const counts = new Map<string, { league: League; records: number; bestRank: number }>();
    for (const record of store.records) {
      push(this.byLeagueStat, `${record.league}|${record.stat}`, record);
      push(this.bySeasonStat, `${record.league}|${record.stat}|${record.season}`, record);
      const ref = playerRef(record.league, record.playerId);
      const seen = counts.get(ref) ?? { league: record.league, records: 0, bestRank: Number.POSITIVE_INFINITY };
      seen.records += 1;
      seen.bestRank = Math.min(seen.bestRank, record.rank);
      counts.set(ref, seen);
      if (!seasonSets.has(record.league)) seasonSets.set(record.league, new Set());
      (seasonSets.get(record.league) as Set<number>).add(record.season);
    }
    // "Many records" is relative to the league: a quarterback has one stat, a hockey forward three.
    const familiarRecords = new Map<League, number>();
    for (const league of seasonSets.keys()) {
      const sorted = [...counts.values()].filter((entry) => entry.league === league).map((entry) => entry.records).sort((x, y) => x - y);
      familiarRecords.set(league, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * TUNING.familiarQuantile))] ?? 1);
    }
    for (const [ref, entry] of counts) {
      this.familiarity.set(ref, familiarity(entry.records, familiarRecords.get(entry.league) ?? 1, entry.bestRank));
    }
    const places = standings(store.records);
    for (const record of store.records) STANDING.set(record, places.get(recordKey(record)) as Standing);
    for (const [league, set] of seasonSets) this.seasons.set(league, [...set].sort((x, y) => x - y));
    for (const [key, records] of this.byLeagueStat) {
      const values = records.map((record) => record.value);
      this.bands.set(key, {
        low: Math.floor(Math.min(...values) * TUNING.plausibleLow),
        high: Math.ceil(Math.max(...values) * TUNING.plausibleHigh),
      });
    }
  }

  era(record: FactRecord): number {
    return eraOfSeason(this.seasons.get(record.league) ?? [], record.season);
  }

  band(league: League, stat: string): Band {
    const band = this.bands.get(`${league}|${stat}`);
    if (!band) throw new Error(`No fact records for ${league} ${stat}`);
    return band;
  }

  weight(record: FactRecord): number {
    const familiar = this.familiarity.get(playerRef(record.league, record.playerId)) ?? TUNING.familiarityFloor;
    return rankWeight(record.rank) * familiar ** TUNING.familiarityPower;
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function subjectOf(record: FactRecord): Subject {
  const subject: Subject = { id: record.playerId, name: record.player, value: record.value };
  if (record.teams && record.teams.length > 0) subject.teams = record.teams;
  if (record.combined) subject.combined = true;
  const standing = STANDING.get(record);
  if (standing) {
    subject.place = standing.place;
    if (standing.tied) subject.tied = true;
  }
  return subject;
}

/** Where a record finished that season, if a Pool has been built over it. */
export function standingOf(record: FactRecord): Standing | undefined {
  return STANDING.get(record);
}

function baseOf(record: FactRecord, ids: string[]) {
  return {
    id: '',
    key: canonicalKey(record.league, record.stat, record.scope, record.season, ids),
    league: record.league,
    stat: record.stat,
    unit: record.unit,
    season: record.season,
    seasonLabel: record.seasonLabel,
    ...(record.seasonNote ? { seasonNote: record.seasonNote } : {}),
    scope: record.scope,
    source: record.source,
  };
}

/** All multiples of `step` in [from, to]. */
function multiples(step: number, from: number, to: number): number[] {
  const out: number[] = [];
  for (let value = Math.ceil(from / step) * step; value <= to; value += step) out.push(value);
  return out;
}

/**
 * Higher or Lower. The benchmark is a round number on the chosen side of the
 * real total: far enough to be fair, close enough to be a real decision.
 * target 0 = "higher" is correct (benchmark below the total), 1 = "lower".
 */
export function buildLine(record: FactRecord, target: number, band: Band, label: string): LineQuestion | null {
  const tuning = tuningFor(record.league, record.stat);
  const value = record.value;
  const minGap = Math.max(tuning.lineMinGap, Math.ceil(value * TUNING.lineMinShare));
  const maxGap = Math.max(value * TUNING.lineMaxShare, minGap + tuning.lineStep);
  const options =
    target === 0
      ? multiples(tuning.lineStep, Math.max(band.low, value - maxGap), value - minGap)
      : multiples(tuning.lineStep, value + minGap, Math.min(band.high, value + maxGap));
  const usable = options.filter((benchmark) => benchmark > 0 && benchmark !== value);
  if (usable.length === 0) return null;
  const benchmark = usable[Math.floor(unitFor(label, recordKey(record), 'benchmark') * usable.length)] as number;
  const question: LineQuestion = {
    ...baseOf(record, [record.playerId]),
    mechanic: 'line',
    subject: subjectOf(record),
    benchmark,
  };
  return problemsWith(question).length === 0 && correctChoice(question) === target ? question : null;
}

/**
 * Closest Guess. Three evenly spaced estimates; the real total sits clearly
 * nearest to the one in the target position (0 = lowest, 2 = highest).
 */
export function buildClosest(record: FactRecord, target: number, band: Band, label: string): ClosestQuestion | null {
  const tuning = tuningFor(record.league, record.stat);
  const value = record.value;
  const step = tuning.optionStep;
  const valid: Array<[number, number, number]> = [];

  for (const share of tuning.spacings) {
    const gap = Math.max(tuning.minSpacing, Math.round((value * share) / step) * step);
    const maxOffset = Math.max(gap * TUNING.closestMaxOffset, step === 1 ? 1 : 0);
    const minMargin = Math.max(1, gap * TUNING.closestMinMargin);
    for (const nearest of multiples(step, value - maxOffset, value + maxOffset)) {
      const low = nearest - target * gap;
      const options: [number, number, number] = [low, low + gap, low + 2 * gap];
      if (options[0] <= 0 || options[0] < band.low || options[2] > band.high) continue;
      const sorted = [...distances(value, options)].sort((x, y) => x - y);
      if ((sorted[1] as number) - (sorted[0] as number) < minMargin) continue;
      if (!valid.some((seen) => seen[0] === options[0] && seen[1] === options[1])) valid.push(options);
    }
  }
  if (valid.length === 0) return null;
  const options = valid[Math.floor(unitFor(label, recordKey(record), 'options') * valid.length)] as [number, number, number];
  const question: ClosestQuestion = {
    ...baseOf(record, [record.playerId]),
    mechanic: 'closest',
    subject: subjectOf(record),
    options,
  };
  return problemsWith(question).length === 0 && correctChoice(question) === target ? question : null;
}

/** Who Had More? target 0 = the first name shown has the larger total. */
export function buildMore(larger: FactRecord, smaller: FactRecord, target: number): MoreQuestion | null {
  if (larger.value <= smaller.value) return null;
  const [a, b] = target === 0 ? [larger, smaller] : [smaller, larger];
  const question: MoreQuestion = {
    ...baseOf(larger, [larger.playerId, smaller.playerId]),
    mechanic: 'more',
    a: subjectOf(a as FactRecord),
    b: subjectOf(b as FactRecord),
  };
  return problemsWith(question).length === 0 && correctChoice(question) === target ? question : null;
}

/** Can these two totals be compared fairly? Same league, stat, season and role; unequal; reasonably close. */
export function comparable(x: FactRecord, y: FactRecord): boolean {
  if (x.league !== y.league || x.stat !== y.stat || x.season !== y.season || x.scope !== y.scope) return false;
  if (x.playerId === y.playerId || x.value === y.value) return false;
  if (!x.role || x.role !== y.role || x.role === 'unknown') return false;
  const high = Math.max(x.value, y.value);
  return (high - Math.min(x.value, y.value)) / high <= TUNING.moreMaxGap;
}

export function relativeGap(x: FactRecord, y: FactRecord): number {
  const high = Math.max(x.value, y.value);
  return (high - Math.min(x.value, y.value)) / high;
}

export function sourceRefs(store: FactStore): Record<string, SourceRef> {
  const refs: Record<string, SourceRef> = {};
  for (const [id, source] of Object.entries(store.sources)) {
    refs[id] = { name: source.short, url: source.page, license: source.license };
  }
  return refs;
}

export function checkNewDays(days: readonly string[], lastPublished: string | null): void {
  if (days.length === 0) throw new Error('No dates to generate.');
  days.forEach((day, i) => {
    if (!isDay(day)) throw new Error(`Not a valid date: ${day}`);
    if (i > 0 && daysBetween(days[i - 1] as string, day) !== 1) {
      throw new Error(`Dates must be consecutive: ${days[i - 1]} is followed by ${day}`);
    }
  });
  if (lastPublished && (days[0] as string) <= lastPublished) {
    throw new Error(
      `${days[0]} is not after the last published date (${lastPublished}). Published days are never regenerated; ` +
        `start at ${addDays(lastPublished, 1)} or later.`,
    );
  }
}

export function generate(input: GenerateInput): GenerateResult {
  const blocklist = input.blocklist ?? EMPTY_BLOCKLIST;
  const blockedPlayers = new Set(blocklist.players);
  const blockedFacts = new Set(blocklist.facts);
  const blockedKeys = new Set(blocklist.keys);
  const history = History.fromLedger(input.ledger);
  checkNewDays(input.days, history.lastDay);

  const pool = new Pool(input.facts);
  const sources = sourceRefs(input.facts);
  const manifests: DayManifest[] = [];
  const relaxations: Relaxation[] = [];

  for (const day of input.days) {
    const state: DayState = { facts: new Set(), players: new Set(), seasons: new Map() };
    const rounds = Object.fromEntries(ROUNDS.map((round) => [round, [] as Question[]])) as Record<RoundId, Question[]>;

    const reserved = input.reserved?.(day) ?? NOTHING_RESERVED;
    for (const slot of planDay(day, input.seed)) {
      const label = `${input.seed}|${day}|${slot.round}|${slot.index}`;
      const picked = fillSlot({ slot, day, label, pool, history, state, blockedPlayers, blockedFacts, blockedKeys, reserved });
      for (const what of picked.relaxed) {
        relaxations.push({ day, slot: `${slot.round} ${slot.index + 1}`, what });
      }
      const question = { ...picked.candidate.question, id: `${day}:${slot.round}:${slot.index + 1}` } as Question;
      rounds[slot.round].push(question);

      for (const record of picked.candidate.records) {
        state.facts.add(recordKey(record));
        state.players.add(playerRef(record.league, record.playerId));
        if (!state.seasons.has(record.league)) state.seasons.set(record.league, new Set());
        (state.seasons.get(record.league) as Set<number>).add(record.season);
      }
      history.recordQuestion(day, question);
    }

    manifests.push({ v: 1, date: day, sources, rounds });
  }

  return { manifests, relaxations };
}

interface SlotContext {
  slot: Slot;
  day: string;
  label: string;
  pool: Pool;
  history: History;
  state: DayState;
  blockedPlayers: Set<string>;
  blockedFacts: Set<string>;
  blockedKeys: Set<string>;
  reserved: Reserved;
}

function fillSlot(context: SlotContext): { candidate: Candidate; relaxed: string[] } {
  const { slot, label } = context;
  const choices = slot.mechanic === 'closest' ? 3 : 2;
  const targets = [slot.target, ...Array.from({ length: choices }, (_, i) => i).filter((i) => i !== slot.target)];
  const stages = [
    { era: true, freshSeason: true, note: '' },
    { era: false, freshSeason: true, note: 'used a different era than planned' },
    { era: false, freshSeason: false, note: 'reused a season already asked about today' },
  ];
  const rng = rngFor(label, 'pick');
  // Aim for one closeness tier per comparison so easy and razor-thin calls both show up.
  const tierRoll = rng();
  let tier = TUNING.moreTiers.length - 1;
  let cumulative = 0;
  for (let i = 0; i < TUNING.moreTiers.length; i += 1) {
    cumulative += (TUNING.moreTiers[i] as { share: number }).share;
    if (tierRoll < cumulative) {
      tier = i;
      break;
    }
  }

  let lastStages: ShortageStage[] = [];
  for (const target of targets) {
    for (const stage of stages) {
      const built = candidatesFor(context, target, stage.era, stage.freshSeason, tier);
      lastStages = built.stages;
      if (built.candidates.length === 0) continue;
      const at = weightedIndex(
        built.candidates.map((candidate) => candidate.weight),
        rng,
      );
      if (at === -1) continue;
      const relaxed: string[] = [];
      if (target !== slot.target) relaxed.push('used a different answer position than planned');
      if (stage.note) relaxed.push(stage.note);
      return { candidate: built.candidates[at] as Candidate, relaxed };
    }
  }
  throw new ShortageError(context.day, slot, lastStages);
}

function playerPenalty(context: SlotContext, record: FactRecord): number {
  const { history, day } = context;
  let weight = 1;
  const since = history.daysSincePlayer(record.league, record.playerId, day);
  if (since <= TUNING.recentPlayerDays) weight *= TUNING.recentPlayerWeight;
  else if (since <= TUNING.weekPlayerDays) weight *= TUNING.weekPlayerWeight;
  if (history.playerUsesWithin(record.league, record.playerId, day, TUNING.busyPlayerWindowDays) >= TUNING.busyPlayerUses) {
    weight *= TUNING.busyPlayerWeight;
  }
  if (history.factWasUsed(recordKey(record))) weight *= TUNING.reusedFactWeight;
  return weight;
}

function candidatesFor(
  context: SlotContext,
  target: number,
  matchEra: boolean,
  freshSeason: boolean,
  tier: number,
): { candidates: Candidate[]; stages: ShortageStage[] } {
  const { slot, pool, history, state, day, label } = context;
  const stages: ShortageStage[] = [];
  const all = pool.byLeagueStat.get(`${slot.league}|${slot.stat}`) ?? [];
  stages.push({ label: `fact records for ${slot.league.toUpperCase()} ${slot.stat}`, remaining: all.length });
  // No data for this league and stat at all: say so plainly instead of making something up.
  if (all.length === 0) return { candidates: [], stages };

  const usedSeasons = state.seasons.get(slot.league) ?? new Set<number>();
  let records = all.filter(
    (record) => (!matchEra || pool.era(record) === slot.era) && (!freshSeason || !usedSeasons.has(record.season)),
  );
  if (matchEra || freshSeason) {
    stages.push({ label: 'in the planned era and a season not yet used today', remaining: records.length });
  }

  records = records.filter(
    (record) =>
      !context.blockedPlayers.has(playerRef(record.league, record.playerId)) && !context.blockedFacts.has(recordKey(record)),
  );
  stages.push({ label: 'not on the blocklist', remaining: records.length });

  const { reserved } = context;
  if (reserved.facts.size + reserved.boards.size + reserved.players.size > 0) {
    records = records.filter(
      (record) =>
        !reserved.facts.has(recordKey(record)) &&
        !reserved.boards.has(boardKey(record.league, record.stat, record.season)) &&
        !reserved.players.has(playerRef(record.league, record.playerId)),
    );
    stages.push({ label: "not shown by that day's other games", remaining: records.length });
  }

  records = records.filter(
    (record) => !state.facts.has(recordKey(record)) && !state.players.has(playerRef(record.league, record.playerId)),
  );
  stages.push({ label: 'player and fact not already used today', remaining: records.length });

  const band = pool.band(slot.league, slot.stat);
  const candidates: Candidate[] = [];

  if (slot.mechanic === 'more') {
    const bySeason = new Map<number, FactRecord[]>();
    for (const record of records) push(bySeason, record.season, record);
    let pairs = 0;
    let fresh = 0;
    let rested = 0;
    const tierSpec = TUNING.moreTiers[tier] as { upTo: number };
    const tierFloor = tier === 0 ? 0 : (TUNING.moreTiers[tier - 1] as { upTo: number }).upTo;
    for (const group of bySeason.values()) {
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          const x = group[i] as FactRecord;
          const y = group[j] as FactRecord;
          if (!comparable(x, y)) continue;
          pairs += 1;
          const key = canonicalKey(x.league, x.stat, x.scope, x.season, [x.playerId, y.playerId]);
          if (history.usedKeys.has(key) || context.blockedKeys.has(key)) continue;
          fresh += 1;
          if (history.matchupCoolingDown(x.league, x.playerId, y.playerId, day)) continue;
          rested += 1;
          const [larger, smaller] = x.value > y.value ? [x, y] : [y, x];
          const question = buildMore(larger, smaller, target);
          if (!question) continue;
          const gap = relativeGap(x, y);
          const inTier = gap > tierFloor && gap <= tierSpec.upTo;
          candidates.push({
            question,
            records: [x, y],
            weight:
              pool.weight(x) * pool.weight(y) * playerPenalty(context, x) * playerPenalty(context, y) * (inTier ? 1 : TUNING.offTierWeight),
          });
        }
      }
    }
    stages.push({ label: 'comparable pairs (same season, same role, unequal, close)', remaining: pairs });
    stages.push({ label: 'pairs never asked before', remaining: fresh });
    stages.push({ label: `pairs outside the ${TUNING.matchupCooldownDays}-day matchup cooldown`, remaining: rested });
    return { candidates, stages };
  }

  const fresh = records.filter((record) => {
    const key = recordKey(record);
    return !history.usedKeys.has(key) && !context.blockedKeys.has(key);
  });
  stages.push({ label: 'totals never asked about before', remaining: fresh.length });

  for (const record of fresh) {
    const question = slot.mechanic === 'line' ? buildLine(record, target, band, label) : buildClosest(record, target, band, label);
    if (!question) continue;
    candidates.push({ question, records: [record], weight: pool.weight(record) * playerPenalty(context, record) });
  }
  stages.push({ label: 'totals that allow a fair question in a plausible range', remaining: candidates.length });
  return { candidates, stages };
}
