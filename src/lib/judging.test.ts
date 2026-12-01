import { describe, expect, it } from "vitest";
import { combine, isComplete, scoreText, weightedScore } from "./judging";

const crit = [
  { id: "a", name: "Vocal ability", weightPct: 40 },
  { id: "b", name: "Stage presence", weightPct: 30 },
  { id: "c", name: "Song quality", weightPct: 30 },
];

describe("judging", () => {
  it("weights scores and counts missing ones as 0 so far", () => {
    expect(weightedScore(crit, { a: 8, b: 7 })).toBeCloseTo(5.3);
    expect(isComplete(crit, { a: 8, b: 7 })).toBe(false);
    expect(isComplete(crit, { a: 8, b: 7, c: 0 })).toBe(true);
    expect(scoreText(5.3)).toBe("5.3");
    expect(scoreText(10)).toBe("10");
    expect(scoreText(8)).toBe("8.0");
  });

  it("mixes public vote share and judges' scores by round share", () => {
    const rows = combine(
      [
        { contestantId: "x", votes: 600 },
        { contestantId: "y", votes: 400 },
      ],
      new Map([
        ["x", 5],
        ["y", 9],
      ]),
      { publicPct: 70, judgesPct: 30 },
    );
    // x: 60*.7 + 50*.3 = 57; y: 40*.7 + 90*.3 = 55
    expect(rows.map((r) => [r.contestantId, r.final])).toEqual([
      ["x", 57],
      ["y", 55],
    ]);
    const flipped = combine([{ contestantId: "x", votes: 600 }, { contestantId: "y", votes: 400 }], new Map([["x", 5], ["y", 9]]), { publicPct: 40, judgesPct: 60 });
    expect(flipped[0]!.contestantId).toBe("y");
  });
});
