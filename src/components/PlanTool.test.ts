import { describe, expect, it } from "vitest";
import type { ScoredAttempt } from "@/layout";
import { comparison, dayOf, dollars, seconds } from "./PlanTool";

const plan = (reverbTime: number, cost: number): ScoredAttempt => ({
  idea: "",
  placements: [],
  cost,
  result: { reverbTime, reverbTimes: [0, 0, 0, 0], sti: 0 },
});

describe("comparison with the simple rule", () => {
  it("is honest when Gemini is better, the same, or worse", () => {
    expect(comparison(plan(0.53, 2500), plan(0.58, 2900))).toBe(
      "Gemini's plan costs $400 less and has less echo.",
    );
    expect(comparison(plan(0.58, 2900), plan(0.583, 2900))).toBe(
      "Gemini's plan costs the same and has about the same echo.",
    );
    expect(comparison(plan(0.7, 3000), plan(0.58, 2900))).toBe(
      "Gemini's plan costs $100 more and has more echo.",
    );
  });
});

it("writes money, times, and dates plainly", () => {
  expect([dollars(1740), dollars(1987.96)]).toEqual(["$1,740", "$1,987.96"]);
  expect(seconds(0.604)).toBe("0.60 s");
  expect(dayOf("2027-01-02")).toBe("January 2, 2027");
});
