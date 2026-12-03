/**
 * A little career ladder for arcade results. Purely for fun: the number is the
 * score, the title is how it feels.
 */
export const TIERS = ['Benched', 'Rookie', 'Starter', 'All-Star', 'MVP', 'Hall of Famer'] as const;
export type Tier = (typeof TIERS)[number];

function ladder(value: number, steps: readonly [number, number, number, number, number]): Tier {
  let rung = 0;
  for (const step of steps) if (value >= step) rung += 1;
  return TIERS[rung] as Tier;
}

/** Sudden Death: correct answers in a row. */
export function streakTier(streak: number): Tier {
  return ladder(streak, [1, 3, 6, 10, 15]);
}

/** Blitz: correct answers, scaled to a 60-second run so every clock length is judged alike. */
export function blitzTier(correct: number, seconds: number): Tier {
  const perMinute = seconds > 0 ? (correct * 60) / seconds : 0;
  return ladder(perMinute, [1, 5, 10, 15, 20]);
}

/** Mystery Player: points left when the name was found. */
export function mysteryTier(points: number): Tier {
  return ladder(points, [1, 20, 40, 60, 80]);
}

/** A daily round: the share of its questions answered correctly. With five questions, each score has its own title. */
export function roundTier(score: number, total: number): Tier {
  const share = total > 0 ? Math.max(0, Math.min(1, score / total)) : 0;
  return TIERS[Math.round(share * (TIERS.length - 1))] as Tier;
}

/** Stat Line: points from 6 (first guess) to 0. */
export function statlineTier(points: number): Tier {
  return ladder(points, [1, 2, 3, 4, 6]);
}

/** Rare Finds: points out of 700. */
export function rareTier(points: number): Tier {
  return ladder(points, [10, 100, 200, 300, 450]);
}
