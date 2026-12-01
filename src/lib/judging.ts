// Judges' scoring maths, shared by the judge portal, the organiser page and the results.

export type Criterion = { id: string; name: string; weightPct: number };

/** One judge's weighted score for an entry, 0–10. Missing criteria count as 0 ("so far"). */
export function weightedScore(criteria: Criterion[], scores: Record<string, number | undefined>): number {
  return criteria.reduce((sum, c) => sum + ((scores[c.id] ?? 0) * c.weightPct) / 100, 0);
}

export const isComplete = (criteria: Criterion[], scores: Record<string, number | undefined>) =>
  criteria.length > 0 && criteria.every((c) => typeof scores[c.id] === "number");

/** "8.2", "10", "0" — one decimal, no trailing ".0" on whole tens. */
export const scoreText = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(/^10\.0$/, "10");

export type CombinedRow = { contestantId: string; votes: number; judges: number | null; publicPct: number; final: number };

/**
 * Final result in one category when a judges round counts (e.g. public 70%, judges 30%). The public part
 * is the entry's share of the category's votes; the judges' part is their average score out of 10. Both
 * become points out of 100, weighted by the rounds' shares. Entries the judges did not score get 0 there.
 */
export function combine(
  entries: { contestantId: string; votes: number }[],
  judges: Map<string, number>,
  shares: { publicPct: number; judgesPct: number },
): CombinedRow[] {
  const total = entries.reduce((s, e) => s + e.votes, 0);
  return entries
    .map((e) => {
      const publicPct = total > 0 ? (e.votes / total) * 100 : 0;
      const j = judges.has(e.contestantId) ? judges.get(e.contestantId)! : null;
      const final = (publicPct * shares.publicPct) / 100 + ((j ?? 0) * 10 * shares.judgesPct) / 100;
      return { contestantId: e.contestantId, votes: e.votes, judges: j, publicPct, final: Math.round(final * 100) / 100 };
    })
    .sort((a, b) => b.final - a.final || b.votes - a.votes);
}
