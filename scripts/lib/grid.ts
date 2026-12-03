import { LEAGUES, LEAGUE_INFO, STATS, statInfo, type League } from '../../src/shared/catalog';
import { formatNumber } from '../../src/shared/format';
import type { GridBank, GridQuestion } from '../../src/shared/grid';
import { lineCells } from '../../src/shared/statline';
import { rngFor, shuffled } from '../../src/shared/rng';
import type { Person } from '../../src/shared/people';
import { playerRef } from './ledger';
import { peopleSources, type PeopleStore } from './people';
import { seasonsInSpan } from './statline';
import { DEFAULT_PICK } from '../../src/shared/picks';

/**
 * The question bank for Big Board. Every question and answer is read off the
 * people files and the fact records; nothing is written by hand except the
 * category names. A question's level (1 to 5) comes from how well known its
 * player is within its category: the best known fifth are level 1.
 */

export const GRID_PER_CATEGORY = 150;

const CATEGORIES = [
  { id: 'college', name: 'Campus', blurb: 'Where they played before the pros' },
  { id: 'born', name: 'Born in', blurb: 'Where they were born' },
  { id: 'leaders', name: 'League leaders', blurb: 'Who led the league that season' },
  { id: 'lines', name: 'Whose line?', blurb: 'Name the player from his numbers' },
  { id: 'teams', name: 'Jerseys', blurb: 'Which team, which season' },
  { id: 'draft', name: 'Draft day', blurb: 'Who picked whom' },
  { id: 'versus', name: 'Who had more?', blurb: 'Two players, one season' },
] as const;

const SPORT: Record<League, string> = { nhl: 'hockey', nba: 'basketball', nfl: 'football' };

interface Draft {
  question: Omit<GridQuestion, 'level'>;
  /** Higher is easier. */
  ease: number;
}

/** Put each category's questions into five levels by ease, the easiest fifth first, and keep a spread sample. */
function leveled(drafts: Draft[], seed: string, category: string): GridQuestion[] {
  const sorted = [...drafts].sort((x, y) => y.ease - x.ease || x.question.id.localeCompare(y.question.id));
  const out: GridQuestion[] = [];
  for (let level = 1 as GridQuestion['level']; level <= 5; level = (level + 1) as GridQuestion['level']) {
    const slice = sorted.slice(Math.floor(((level - 1) * sorted.length) / 5), Math.floor((level * sorted.length) / 5));
    for (const draft of shuffled(slice, rngFor(seed, 'grid', category, level)).slice(0, Math.ceil(GRID_PER_CATEGORY / 5))) out.push({ ...draft.question, level });
  }
  return out;
}

export function buildGrid(store: PeopleStore, through: Record<League, number>, id: string, seed: string): GridBank {
  const familiar = (person: Person): number => store.familiarity.get(playerRef(person.league, person.id)) ?? 0;
  const everyone = LEAGUES.flatMap((league) => store.files[league].people);
  const uniqueName = new Map<string, number>();
  for (const person of everyone) uniqueName.set(`${person.league}|${person.name}`, (uniqueName.get(`${person.league}|${person.name}`) ?? 0) + 1);
  const known = everyone.filter((person) => uniqueName.get(`${person.league}|${person.name}`) === 1 && familiar(person) >= 0.35);
  const drafts: Record<string, Draft[]> = Object.fromEntries(CATEGORIES.map((category) => [category.id, []]));

  for (const person of known) {
    const ease = familiar(person);
    const league = LEAGUE_INFO[person.league].name;
    if (person.college && !person.highSchool) {
      drafts.college!.push({ ease, question: { id: `college:${person.league}:${person.id}`, category: 'college', ask: `Where did ${person.name} play college ${SPORT[person.league]}?`, answer: person.college, detail: [person.position, league].filter(Boolean).join(', ') } });
    }
    if (person.born) {
      drafts.born!.push({ ease, question: { id: `born:${person.league}:${person.id}`, category: 'born', ask: `Where was ${person.name} born?`, answer: person.born, detail: `Any answer with the right city counts. ${[person.position, league].filter(Boolean).join(', ')}` } });
    }
    if (person.draft) {
      drafts.draft!.push({ ease, question: { id: `draft:${person.league}:${person.id}`, category: 'draft', ask: `Which team drafted ${person.name} in ${person.draft.year}?`, answer: `The ${person.draft.team}`, detail: `Round ${person.draft.round}, pick ${person.draft.pick}` } });
    }
    // A team question only when he played for more than one team, so the answer is not simply "his team".
    const teams = new Set(person.seasons.flatMap((season) => season.teams));
    if (teams.size >= 2) {
      const season = seasonsInSpan(person, DEFAULT_PICK, through).find((one) => one.teams.length === 1);
      if (season) {
        drafts.teams!.push({ ease, question: { id: `teams:${person.league}:${person.id}:${season.season}`, category: 'teams', ask: `Which team did ${person.name} play for in ${season.seasonLabel}?`, answer: `The ${season.teams[0]}`, detail: [person.position, league].filter(Boolean).join(', ') } });
      }
    }
    const best = seasonsInSpan(person, DEFAULT_PICK, through)[0];
    if (best) {
      const line = lineCells(person.kind, best).map((cell) => `${cell.value} ${cell.label}`).join(' · ');
      drafts.lines!.push({ ease, question: { id: `lines:${person.league}:${person.id}:${best.season}`, category: 'lines', ask: `Whose season? ${best.seasonLabel} ${league}: ${line}`, answer: person.name, detail: best.teams.length > 0 ? best.teams.join(' and ') : undefined } });
    }
  }

  // League leaders and head-to-heads come straight from the fact records.
  const people = new Map(everyone.map((person) => [playerRef(person.league, person.id), person]));
  for (const league of LEAGUES) {
    for (const stat of STATS[league]) {
      const bySeason = new Map<number, typeof store.facts.records>();
      for (const record of store.facts.records) if (record.league === league && record.stat === stat.key) (bySeason.get(record.season) ?? bySeason.set(record.season, []).get(record.season)!).push(record);
      for (const [season, records] of bySeason) {
        const sorted = [...records].sort((x, y) => y.value - x.value);
        const [first, second] = sorted;
        if (!first || !second || first.value === second.value) continue;
        const person = people.get(playerRef(league, first.playerId));
        if (!person || uniqueName.get(`${league}|${person.name}`) !== 1) continue;
        const scope = league === 'nfl' ? (stat.key === 'passing_yards' ? 'quarterbacks' : stat.key === 'rushing_yards' ? 'running backs' : 'receivers and tight ends') : `the ${LEAGUE_INFO[league].name}`;
        drafts.leaders!.push({
          ease: familiar(person) + (season - 2000) / 100,
          question: { id: `leaders:${league}:${stat.key}:${season}`, category: 'leaders', ask: `Who led ${scope} in ${statInfo(league, stat.key).name} in ${first.seasonLabel}${league === 'nfl' ? ` (${LEAGUE_INFO[league].name})` : ''}?`, answer: person.name, detail: `${formatNumber(first.value)} ${statInfo(league, stat.key).name}` },
        });
        // Head to head: the leader and someone well known a few places down.
        for (const other of sorted.slice(2, 8)) {
          const rival = people.get(playerRef(league, other.playerId));
          if (!rival || uniqueName.get(`${league}|${rival.name}`) !== 1 || familiar(rival) < 0.5) continue;
          const gap = (first.value - other.value) / first.value;
          const [a, b] = (season + other.value) % 2 === 0 ? [person, rival] : [rival, person];
          drafts.versus!.push({
            ease: (familiar(person) + familiar(rival)) / 2 + gap,
            question: { id: `versus:${league}:${stat.key}:${season}:${other.playerId}`, category: 'versus', ask: `Who had more ${statInfo(league, stat.key).name} in ${first.seasonLabel} (${LEAGUE_INFO[league].name}): ${a.name} or ${b.name}?`, answer: person.name, detail: `${person.name} ${formatNumber(first.value)}, ${rival.name} ${formatNumber(other.value)}` },
          });
          break;
        }
      }
    }
  }

  const questions = CATEGORIES.flatMap((category) => leveled(drafts[category.id] ?? [], `${seed}|${id}`, category.id));
  return { v: 1, id, sources: peopleSources(store, LEAGUES), categories: CATEGORIES.map((category) => ({ ...category })), questions };
}
