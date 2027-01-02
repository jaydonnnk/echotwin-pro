import { describe, expect, it } from "vitest";
import { judge, orderProblems, type Evidence } from "./verdict";

const range = { shortest: 0.8, middle: 1, longest: 1.2 };

describe("judge", () => {
  it.each([0.8, 0.9, 1, 1.2])("passes %f s against a middle of 1 s", (time) => {
    expect(judge(range, 2, time).passed).toBe(true);
  });
  it.each([0.79, 1.21])("misses %f s against a middle of 1 s", (time) => {
    const verdict = judge(range, 2, time);
    expect(verdict.passed).toBe(false);
    expect(verdict.claim).toBe("The app predicts the direction of change.");
  });
  it("measures from the middle, even when the range is wider than the pass mark", () => {
    const verdict = judge({ shortest: 0.5, middle: 1, longest: 1.5 }, 2, 1.4);
    expect(verdict).toMatchObject({ insideRange: true, passed: false });
  });
  it("claims nothing when it missed and the room did not clearly change", () => {
    const verdict = judge(range, 2, 1.95);
    expect(verdict.fell).toBe(false);
    expect(verdict.claim).toMatch(/^None\./);
  });
});

describe("orderProblems", () => {
  const good: Evidence = {
    predictionCommits: [{ hash: "abcdef123", time: 1000 }],
    predictionUnchanged: true,
    recordings: [{ file: "claps.m4a", recordedAt: 2000 }],
    commitsAfterTreated: [],
  };

  it("accepts a prediction committed before every recording", () => {
    expect(orderProblems(good)).toEqual([]);
  });
  it("refuses a prediction that is not committed", () => {
    expect(orderProblems({ ...good, predictionCommits: [] })).toHaveLength(1);
  });
  it("refuses a file changed since its commit", () => {
    expect(orderProblems({ ...good, predictionUnchanged: false })).toHaveLength(1);
  });
  it("refuses any change after a recording, even one that was undone", () => {
    const predictionCommits = [{ hash: "f00", time: 3000 }, ...good.predictionCommits];
    expect(orderProblems({ ...good, predictionCommits })[0]).toMatch(/recorded before/);
  });
  it("refuses a change after the treated numbers were committed", () => {
    expect(
      orderProblems({ ...good, commitsAfterTreated: ["abcdef123"] })[0],
    ).toMatch(/abcdef1/);
  });
});
