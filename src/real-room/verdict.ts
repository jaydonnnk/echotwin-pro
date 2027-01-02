import { PASS_MARGIN, type Range } from "./predict";

/** A smaller drop than this could be clap-to-clap variation. Our own choice. */
const CLEAR_DROP = 0.05;

export type Verdict = {
  passed: boolean;
  /** How far the measured time is from the middle: 0.1 is 10% longer. */
  offBy: number;
  insideRange: boolean;
  /** Whether the room clearly became less echoey, as predicted. */
  fell: boolean;
  /** The most that may be said about this test in public. */
  claim: string;
};

/** Such as "3.1% longer". */
export const offText = (offBy: number) =>
  `${Math.abs(offBy * 100).toFixed(1)}% ${offBy < 0 ? "shorter" : "longer"}`;

/** Compares one measured time with one prediction. All times are in seconds. */
export function judge(
  predicted: Range,
  bareMeasured: number,
  treatedMeasured: number,
): Verdict {
  const offBy = treatedMeasured / predicted.middle - 1;
  // The slack only absorbs rounding, so that exactly 20% still passes.
  const passed = Math.abs(offBy) <= PASS_MARGIN + 1e-9;
  const fell = treatedMeasured < bareMeasured * (1 - CLEAR_DROP);
  let claim: string;
  if (passed) {
    claim = `In this one room, the measured reverb time was ${offText(offBy)} than the middle of the range predicted beforehand.`;
  } else if (fell) {
    claim = "The app predicts the direction of change.";
  } else {
    claim =
      "None. The reverb time did not clearly fall, so not even the direction of change was shown.";
  }
  return {
    passed,
    offBy,
    insideRange:
      treatedMeasured >= predicted.shortest &&
      treatedMeasured <= predicted.longest,
    fell,
    claim,
  };
}

/** What Git and the recordings say about the order of events. Times in ms. */
export type Evidence = {
  /** Commits that touched the prediction, newest first. */
  predictionCommits: { hash: string; time: number }[];
  /** True if the file on disk is exactly the committed one. */
  predictionUnchanged: boolean;
  recordings: { file: string; recordedAt: number }[];
  /**
   * Prediction commits that are not older than the commit that first added the
   * treated numbers. Empty while those numbers are not committed.
   */
  commitsAfterTreated: string[];
};

/** Every reason not to trust that the prediction came first. Empty is good. */
export function orderProblems(evidence: Evidence): string[] {
  const { predictionCommits, recordings } = evidence;
  if (predictionCommits.length === 0) {
    return ["The prediction is not committed to Git."];
  }
  const problems: string[] = [];
  if (!evidence.predictionUnchanged) {
    problems.push(
      "prediction.json was changed after it was committed. To undo that, run git restore on it.",
    );
  }
  const last = Math.max(...predictionCommits.map(({ time }) => time));
  for (const { file, recordedAt } of recordings) {
    if (recordedAt <= last) {
      problems.push(
        `The prediction was last committed at ${new Date(last).toISOString()}, but ${file} was recorded before that, at ${new Date(recordedAt).toISOString()}.`,
      );
    }
  }
  if (evidence.commitsAfterTreated.length > 0) {
    problems.push(
      `The prediction was changed after the treated numbers were committed, in ${evidence.commitsAfterTreated.map((hash) => hash.slice(0, 7)).join(", ")}.`,
    );
  }
  return problems;
}
