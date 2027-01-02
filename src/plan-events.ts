import type { SimResult } from "@/acoustics/simulate";
import type { PlanAttempt, ScoredAttempt } from "@/layout";

/**
 * What `/api/plan` streams, one JSON value on each line, in this order:
 * `start`, `baseline`, any number of `turn` and `attempt`, then `done`.
 */
export type PlanEvent =
  | { type: "start"; bare: SimResult }
  | {
      type: "baseline";
      /** `null` if the budget buys nothing that fits. */
      plan: ScoredAttempt | null;
      /** What the rule would spend to reach the target, or `null` if it cannot. */
      costToTarget: number | null;
    }
  /** Gemini has been asked for its next layouts. The first turn is 1. */
  | { type: "turn"; turn: number }
  | { type: "attempt"; attempt: PlanAttempt }
  | { type: "done"; ending: PlanEnding };

/** Why planning ended. With "unavailable", attempts made before it still count. */
export type PlanEnding = "finished" | "out-of-time" | "unavailable";
