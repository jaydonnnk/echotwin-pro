/**
 * The real-room test: predict first, then measure. See docs/real-room-test.md.
 *
 *   npm run real-room -- new <folder>              starts a test
 *   npm run real-room -- measure <folder> bare     reads the bare-room claps
 *   npm run real-room -- predict <folder>          writes prediction.json
 *   npm run real-room -- status <folder>           says what to do next
 *   npm run real-room -- measure <folder> treated  reads the claps with blankets
 *   npm run real-room -- compare <folder>          writes result.json
 *   npm run real-room -- dry-run                   tries it all on made-up data
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { analyzeClaps } from "@/acoustics/claps";
import { BANDS } from "@/acoustics/absorption";
import { DEFAULT_SCATTERING } from "@/acoustics/simulate";
import { BLANKET_ABSORPTION } from "@/real-room/blankets";
import {
  combine,
  measurementSchema,
  type Measurement,
  type RecordingResult,
} from "@/real-room/measurement";
import {
  average,
  MAX_ADJUSTMENT,
  MatchError,
  PASS_MARGIN,
  predict,
  PREDICTION_RAYS,
  type Prediction,
  type Range,
} from "@/real-room/predict";
import {
  BLANK_TEST_PLAN,
  PlanError,
  readTestPlan,
  type TestPlan,
} from "@/real-room/test-plan";
import { judge, offText, orderProblems } from "@/real-room/verdict";
import { listRecordings, readRecording } from "./real-room-audio";
import {
  commitsOf,
  gatherEvidence,
  isCommitted,
  isPushed,
  simulatorVersion,
} from "./real-room-git";

const RUN = "npm run real-room --";
const MADE_UP = "MADE-UP DATA. NOT A REAL MEASUREMENT.";
const METHOD = [
  "1. Measure the bare room with claps.",
  `2. Add the same small amount to the absorption of every bare surface, one amount for each band and at most ${MAX_ADJUSTMENT} either way, until the simulator repeats the measured bare room.`,
  "3. Add the blankets, once with low and once with high published absorption. They are not adjusted.",
  "4. The two results are the ends of the range. The pass mark is measured from its middle.",
];

/** A mistake the tester can fix. Shown without a stack trace. */
class Stop extends Error {}

type PredictionFile = {
  label: string;
  madeUp: boolean;
  predictedAt: string;
  passMark: string;
  prediction: Prediction;
  input: { plan: TestPlan; bare: Measurement };
  blanketAbsorption: Partial<typeof BLANKET_ABSORPTION>;
  method: string[];
  simulator: ReturnType<typeof simulatorVersion> & {
    rays: number;
    scattering: number;
  };
};

const filesIn = (folder: string) => ({
  plan: path.join(folder, "room.json"),
  bare: path.join(folder, "bare.json"),
  prediction: path.join(folder, "prediction.json"),
  treated: path.join(folder, "treated.json"),
  result: path.join(folder, "result.json"),
  recordings: {
    bare: path.join(folder, "recordings", "bare"),
    treated: path.join(folder, "recordings", "treated"),
    voice: path.join(folder, "recordings", "voice"),
  },
});

const show = (file: string) => path.relative(process.cwd(), file) || ".";
const seconds = (time: number | null) =>
  time === null ? "no reading" : `${time.toFixed(2)} s`;
const range = ({ shortest, middle, longest }: Range) =>
  `${seconds(shortest)} to ${seconds(longest)}, middle ${seconds(middle)}`;

function readJson(file: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Stop(`${show(file)} does not exist yet.`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Stop(`${show(file)} is not valid JSON: ${String(error)}`);
  }
}

/** Times are kept to a tenth of a millisecond, far finer than any clap. */
function writeJson(file: string, value: unknown) {
  const text = JSON.stringify(
    value,
    (_, item) =>
      typeof item === "number" ? Number(item.toFixed(4)) : (item as unknown),
    2,
  );
  writeFileSync(file, `${text}\n`);
  console.log(`\nWrote ${show(file)}`);
}

const readMeasurement = (file: string) =>
  measurementSchema.parse(readJson(file));

/** Commands to save a folder, ready to copy. Recordings are ignored by Git. */
const saveCommands = (folder: string, message: string) =>
  [
    `git add ${show(folder)}`,
    `git commit -m "${message}"`,
    "git push",
  ].map((command) => `  ${command}`).join("\n");

function startTest(folder: string) {
  const files = filesIn(folder);
  if (existsSync(files.plan)) throw new Stop(`${show(files.plan)} exists.`);
  Object.values(files.recordings).forEach((recordings) =>
    mkdirSync(recordings, { recursive: true }),
  );
  writeJson(files.plan, BLANK_TEST_PLAN);
  console.log(
    `Fill in every null. docs/real-room-test.md says how.\nThis repository is public, so give no address and no names.`,
  );
}

/** Stops unless the saved prediction is known to be older than every clap. */
function requirePredictionFirst(
  folder: string,
  recordings: { file: string; recordedAt: number }[],
) {
  const files = filesIn(folder);
  const problems = orderProblems(
    gatherEvidence(files.prediction, files.treated, recordings),
  );
  if (problems.length === 0) return;
  throw new Stop(
    [
      "Refused. The prediction must be committed before the treated claps are recorded.",
      ...problems.map((problem) => `  ${problem}`),
      "If the order was wrong, commit the prediction, and then record the treated claps again.",
    ].join("\n"),
  );
}

function measure(folder: string, phase: string | undefined) {
  if (phase !== "bare" && phase !== "treated") {
    throw new Stop("Say which recordings to read: bare or treated.");
  }
  const files = filesIn(folder);
  const plan = readJson(files.plan) as { madeUp?: unknown };
  const found = listRecordings(files.recordings[phase]);
  if (found.length === 0) {
    throw new Stop(`Put the clap recordings in ${show(files.recordings[phase])}`);
  }
  const recordings = found.map(readRecording);

  if (phase === "treated") {
    requirePredictionFirst(
      folder,
      recordings.map(({ file, recordedAt }) => ({
        file,
        recordedAt: recordedAt.getTime(),
      })),
    );
    const bare = readMeasurement(files.bare).recordings;
    for (const { file, sha256 } of recordings) {
      const twin = bare.find((recording) => recording.sha256 === sha256);
      if (twin) {
        throw new Stop(
          `${file} is the same recording as "${twin.name}".`,
        );
      }
    }
  }

  const results = recordings.map((recording, i): RecordingResult => {
    const { samples, sampleRate, sha256, timeSource } = recording;
    const reading = analyzeClaps(samples, sampleRate);
    const bands = reading.ok ? reading.bands : [];
    const perBand = <T,>(pick: (band: number) => T) =>
      BANDS.map((_, band) => pick(band)) as [T, T, T, T];
    return {
      name: `${phase} ${i + 1}`,
      sha256,
      recordedAt: recording.recordedAt.toISOString(),
      timeSource,
      reverbTimes: perBand((band) => bands[band]?.seconds ?? null),
      spread: perBand((band) => {
        const own = bands[band];
        return own && own.seconds !== null ? own.spread : null;
      }),
      claps: perBand((band) => {
        const own = bands[band];
        return own && own.seconds !== null ? own.claps : 0;
      }),
      refusals: reading.ok
        ? reading.bands.flatMap((band) =>
            band.seconds === null ? [`${band.hz} Hz: ${band.refusal}`] : [],
          )
        : [reading.message],
    };
  });
  results.forEach((result, i) => {
    console.log(
      `\n${recordings[i].file}, recorded ${recordings[i].recordedAt.toLocaleString()}`,
    );
    BANDS.forEach((hz, band) => {
      const time = result.reverbTimes[band];
      const detail =
        time === null
          ? ""
          : `, ${result.claps[band]} claps, spread ${seconds(result.spread[band])}`;
      console.log(`  ${String(hz).padStart(4)} Hz  ${seconds(time)}${detail}`);
    });
    result.refusals.forEach((refusal) => console.log(`  Refused: ${refusal}`));
  });

  const reverbTimes = combine(results);
  if (reverbTimes[1] === null || reverbTimes[2] === null) {
    throw new Stop(
      "\nNothing saved. The test needs a clean reading at both 1000 and 2000 Hz, so record the claps again.",
    );
  }
  const madeUp = plan.madeUp !== false;
  writeJson(files[phase], {
    label: madeUp ? MADE_UP : "Measured from clap recordings.",
    madeUp,
    phase,
    measuredAt: new Date().toISOString(),
    reverbTimes,
    recordings: results,
  } satisfies Measurement);
  if (phase === "bare" && existsSync(files.prediction)) {
    console.log("The saved prediction used older numbers, so run predict again.");
  }
  console.log(
    `Next: ${RUN} ${phase === "bare" ? "predict" : "compare"} ${show(folder)}`,
  );
}

const FEET = 0.3048;

function printPrediction({ prediction, madeUp, input }: PredictionFile) {
  if (madeUp) console.log(`\n${MADE_UP}`);
  const { room, blankets } = input.plan;
  const sides = [room.width, room.length, room.height];
  const area = blankets.reduce((sum, { width, height }) => sum + width * height, 0);
  console.log(
    `\nRoom:     ${sides.map((side) => side.toFixed(2)).join(" x ")} m (${sides.map((side) => (side / FEET).toFixed(1)).join(" x ")} ft), width x length x height`,
  );
  console.log(
    `Blankets: ${blankets.length}, ${area.toFixed(1)} m2 in all (${(area / FEET ** 2).toFixed(0)} sq ft)`,
  );
  console.log(
    "\n  Band     Bare measured  Model before  Model after  Absorption added  Treated, modeled",
  );
  for (const band of prediction.bands) {
    const added = band.absorptionAdded;
    console.log(
      [
        `  ${String(band.hz).padStart(4)} Hz`,
        seconds(band.bareMeasured).padStart(13),
        seconds(band.bareModelBeforeMatching).padStart(12),
        seconds(band.bareModelAfterMatching).padStart(11),
        (added === null
          ? "none"
          : `${added < 0 ? "-" : "+"}${Math.abs(added).toFixed(3)}`
        ).padStart(16),
        band.treated
          ? `${seconds(band.treated.shortest)} to ${seconds(band.treated.longest)}${band.counts ? "" : " (does not count)"}`
          : "none",
      ].join("  "),
    );
  }
  console.log(`\n${prediction.bandsNote}`);
  console.log(`Bare room, measured:       ${seconds(prediction.bare)}`);
  console.log(`With blankets, predicted:  ${range(prediction.treated)}`);
  const { middle } = prediction.treated;
  console.log(
    `To pass, the measured time must be ${seconds(middle * (1 - PASS_MARGIN))} to ${seconds(middle * (1 + PASS_MARGIN))}.`,
  );
  console.log(
    `If the empty walls scatter less sound than the app assumes, the middle would be ${seconds(prediction.ifWallsScatterLess.treated.middle)}. This does not change the pass mark.`,
  );
  if (!prediction.convincing) {
    console.log(
      "WARNING: the change is so small that an unchanged room would pass too. Plan for more blankets, and predict again.",
    );
  }
}

function writePrediction(folder: string) {
  const files = filesIn(folder);
  if (
    existsSync(files.treated) ||
    listRecordings(files.recordings.treated).length > 0
  ) {
    throw new Stop(
      "Refused. There are already treated recordings, so this would not be a prediction.",
    );
  }
  const plan = readTestPlan(readJson(files.plan));
  const bare = readMeasurement(files.bare);
  const version = simulatorVersion();
  if (!plan.madeUp && bare.madeUp) {
    throw new Stop("bare.json holds made-up data, but room.json says it is real.");
  }
  if (!plan.madeUp && version.uncommittedChanges) {
    throw new Stop(
      "Refused. The simulator has uncommitted changes, so nobody could repeat this prediction. Commit them first.",
    );
  }
  const madeUp = plan.madeUp || bare.madeUp;
  console.log(`Predicting "${plan.name}". This takes up to half a minute.`);
  const prediction = predict(plan, bare.reverbTimes);
  const kinds = new Set(plan.blankets.map(({ kind }) => kind));
  const file: PredictionFile = {
    label: madeUp
      ? MADE_UP
      : "Modeled. A prediction made from the measured bare room.",
    madeUp,
    predictedAt: new Date().toISOString(),
    passMark: `The measured time is within ${PASS_MARGIN * 100}% of the middle of the predicted range.`,
    prediction,
    input: { plan, bare },
    blanketAbsorption: Object.fromEntries(
      [...kinds].map((kind) => [kind, BLANKET_ABSORPTION[kind]]),
    ),
    method: METHOD,
    simulator: {
      ...version,
      rays: PREDICTION_RAYS,
      scattering: DEFAULT_SCATTERING,
    },
  };
  printPrediction(file);
  writeJson(files.prediction, file);
  console.log(
    `Hang nothing yet. Save the prediction first:\n${saveCommands(folder, `Predict ${path.basename(folder)} with blankets`)}\nThen: ${RUN} status ${show(folder)}`,
  );
}

function compare(folder: string) {
  const files = filesIn(folder);
  // Checked first, so a broken order never shows a verdict.
  if (!isCommitted(files.prediction)) requirePredictionFirst(folder, []);
  const saved = readJson(files.prediction) as PredictionFile;
  const treated = readMeasurement(files.treated);
  requirePredictionFirst(
    folder,
    treated.recordings.map(({ name, recordedAt }) => ({
      file: `the recording "${name}"`,
      recordedAt: Date.parse(recordedAt),
    })),
  );

  const { prediction } = saved;
  const bands = prediction.bands.flatMap(({ counts }, band) =>
    counts ? [band] : [],
  );
  const time = average(treated.reverbTimes, bands);
  if (time === null) {
    throw new Stop(
      "A band that counts has no clean treated reading. Record the treated claps again.",
    );
  }
  const verdict = judge(prediction.treated, prediction.bare, time);
  const madeUp = saved.madeUp || treated.madeUp;
  const commit = commitsOf(files.prediction)[0];
  const pushed = isPushed(folder, commit.hash);

  if (madeUp) console.log(`\n${MADE_UP}`);
  console.log(`\n${saved.input.plan.name}`);
  console.log(`Average of ${bands.map((band) => BANDS[band]).join(", ")} Hz`);
  console.log(`  Bare room, measured:       ${seconds(prediction.bare)}`);
  console.log(`  With blankets, predicted:  ${range(prediction.treated)}`);
  console.log(`  With blankets, measured:   ${seconds(time)}, ${offText(verdict.offBy)} than the middle`);
  console.log(
    verdict.passed
      ? `\nPASS. Within ${PASS_MARGIN * 100}% of the middle.`
      : `\nMISS. The prediction was wrong by more than ${PASS_MARGIN * 100}%.`,
  );
  if (verdict.passed && !prediction.convincing) {
    console.log(
      "But an unchanged room would have passed too, so this proves little.",
    );
  }
  console.log(`What may be claimed: ${verdict.claim}`);
  if (!pushed) {
    console.log(
      "The prediction is not on GitHub yet, so nobody else can see that it came first. Push now.",
    );
  }
  writeJson(files.result, {
    label: madeUp
      ? MADE_UP
      : "Bare and treated times are measured. The range is modeled.",
    madeUp,
    comparedAt: new Date().toISOString(),
    bandsHz: bands.map((band) => BANDS[band]),
    bareMeasured: prediction.bare,
    treatedPredicted: prediction.treated,
    treatedMeasured: time,
    ...verdict,
    convincing: prediction.convincing,
    predictionCommit: commit.hash,
    predictionCommittedAt: new Date(commit.time).toISOString(),
    predictionOnServer: pushed,
  });
  console.log(
    `Save it, pass or miss:\n${saveCommands(folder, `Record the measured result of ${path.basename(folder)}`)}`,
  );
}

/** The next step, worked out from the files that exist. */
function nextStep(folder: string) {
  const files = filesIn(folder);
  const run = (command: string, phase = "") =>
    `${RUN} ${command} ${show(folder)}${phase && ` ${phase}`}`;
  const has = (recordings: string) => listRecordings(recordings).length > 0;

  if (!existsSync(files.plan)) return `Start the test: ${run("new")}`;
  if (existsSync(files.result)) {
    return isCommitted(files.result)
      ? "Finished. Both numbers are saved."
      : `Save the result:\n${saveCommands(folder, "Record the measured result")}`;
  }
  if (existsSync(files.treated)) return `Compare: ${run("compare")}`;
  // Lists what is missing or wrong in room.json.
  readTestPlan(readJson(files.plan));
  if (!existsSync(files.bare)) {
    return has(files.recordings.bare)
      ? `Read the bare claps: ${run("measure", "bare")}`
      : `Record the bare claps, and put them in ${show(files.recordings.bare)}`;
  }
  if (!existsSync(files.prediction)) return `Predict: ${run("predict")}`;
  const [commit] = commitsOf(files.prediction);
  if (!commit || !isCommitted(files.prediction)) {
    return `STOP. Hang nothing yet. Commit the prediction first:\n${saveCommands(folder, "Predict the room with blankets")}`;
  }
  if (!isPushed(folder, commit.hash)) {
    return "STOP. Hang nothing yet. Push first, so the public can see the prediction came first:\n  git push";
  }
  return has(files.recordings.treated)
    ? `Read the treated claps: ${run("measure", "treated")}`
    : `OK TO HANG THE BLANKETS. The prediction is committed and pushed.\nThen record the treated claps, and put them in ${show(files.recordings.treated)}`;
}

async function main([command, target, phase]: string[]) {
  if (command === "dry-run") {
    const { dryRun } = await import("./real-room-dry-run");
    return dryRun();
  }
  const commands: Record<string, (folder: string) => void> = {
    new: startTest,
    measure: (folder) => measure(folder, phase),
    predict: writePrediction,
    status: (folder) => console.log(nextStep(folder)),
    compare,
  };
  const action = command && commands[command];
  if (!action || !target) {
    throw new Stop(
      `Use: ${RUN} new|measure|predict|status|compare <folder> [bare|treated]\n  or: ${RUN} dry-run`,
    );
  }
  action(path.resolve(target));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  if (error instanceof PlanError) {
    console.error("room.json is not ready:");
    error.problems.forEach((problem) => console.error(`  ${problem}`));
  } else if (error instanceof Stop || error instanceof MatchError) {
    console.error(error.message);
  } else {
    throw error;
  }
  process.exitCode = 1;
}
