import type { League, RoundId, Scope } from './catalog';
import type { ExtrasRef } from './extras';

/**
 * Shapes of the files the browser downloads. A published day file is
 * immutable, so anything added here later must be optional.
 */

export interface SourceRef {
  /** Short label shown next to a revealed answer. */
  name: string;
  /** Human-readable landing page for the dataset. Opens only when tapped. */
  url: string;
  license: string;
}

export interface Subject {
  /** Stable player id from the source dataset. */
  id: string;
  name: string;
  /** Exact regular-season total from the source record. */
  value: number;
  /** Teams the total spans, when the source lists more than one. */
  teams?: string[];
  /** True when the total is a combined figure across two or more teams. */
  combined?: true;
  /**
   * Where the total ranked that season among the leaders the game keeps: 1 for
   * the leader, and players level on a total share a place. For NFL rushing and
   * receiving the ranking is within the position. Added after launch, so optional.
   */
  place?: number;
  /** True when another of those leaders had the same total. */
  tied?: true;
}

interface QuestionBase {
  /** `${date}:${round}:${n}` with n starting at 1. */
  id: string;
  /** Canonical meaning key: league|stat|scope|season|sorted subject ids. */
  key: string;
  league: League;
  stat: string;
  unit: string;
  /** Season id from the source: ending year for NHL and NBA, season year for NFL. */
  season: number;
  /** "2023–24" or "2024". */
  seasonLabel: string;
  /** Present when the season was not a full-length schedule, e.g. "48 games per team". */
  seasonNote?: string;
  scope: Scope;
  /** Key into DayManifest.sources. */
  source: string;
}

/** Who Had More? Choices are [a, b]. */
export interface MoreQuestion extends QuestionBase {
  mechanic: 'more';
  a: Subject;
  b: Subject;
}

/** Higher or Lower? Choices are [higher, lower]. */
export interface LineQuestion extends QuestionBase {
  mechanic: 'line';
  subject: Subject;
  benchmark: number;
}

/** Closest Guess. Choices are the three options, ascending. */
export interface ClosestQuestion extends QuestionBase {
  mechanic: 'closest';
  subject: Subject;
  options: [number, number, number];
}

export type Question = MoreQuestion | LineQuestion | ClosestQuestion;

export interface DayManifest {
  v: 1;
  /** UTC date, YYYY-MM-DD. */
  date: string;
  sources: Record<string, SourceRef>;
  rounds: Record<RoundId, Question[]>;
}

export interface DayIndex {
  v: 1;
  /** Published UTC dates, ascending. */
  days: string[];
  /** Versions of the arcade data, and the day each takes over. Absent on a site without arcade modes. */
  extras?: ExtrasRef[];
}
