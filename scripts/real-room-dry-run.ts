/**
 * Runs the whole test on made-up recordings with a known answer.
 *
 * Everything happens in a temporary folder outside this project, which is deleted
 * at the end, and every file says MADE-UP. Nothing here is a real result.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BANDS, type Bands } from "@/acoustics/absorption";
import type { Measurement } from "@/real-room/measurement";
import { isInstalled, writeWav } from "./real-room-audio";

const SCRIPT = fileURLToPath(new URL("./real-room.mts", import.meta.url));
const HOOKS = new URL("./real-room-hooks.mjs", import.meta.url).href;

/** The known answers: the seconds that each made-up recording fades in. */
const BARE: Bands = [1.6, 1.5, 1.3, 1.0];
const TREATED: Bands = [0.95, 0.75, 0.68, 0.6];
/** As if the blankets had done far less than predicted. */
const WEAK: Bands = [1.45, 1.35, 1.2, 0.95];
/** How closely the clap reader must repeat a known answer. */
const READING_MARGIN = 0.07;

const TEST = {
  name: "Made-up garage",
  madeUp: true,
  units: "m",
  bathroom: false,
  room: {
    width: 4,
    length: 6,
    height: 2.6,
    surfaces: {
      front: "painted-brick",
      right: "painted-brick",
      back: "painted-brick",
      left: "painted-brick",
      floor: "concrete",
      ceiling: "concrete",
    },
    openings: [
      { kind: "door", wall: "front", left: 1.5, bottom: 0, width: 0.9, height: 2 },
    ],
  },
  blankets: [
    { name: "Duvet 1", kind: "duvet", wall: "right", left: 0.5, bottom: 0.3, width: 2, height: 2 },
    { name: "Duvet 2", kind: "duvet", wall: "back", left: 1, bottom: 0.3, width: 2, height: 2 },
    { name: "Blanket 1", kind: "blanket", wall: "right", left: 3, bottom: 0.3, width: 2, height: 2 },
  ],
};

const SAMPLE_RATE = 48_000;
const CLAPS = 5;
const SECONDS_APART = 3;

/** Steady noise that is the same on every run. */
function noiseSource(seed: number) {
  let state = seed;
  const uniform = () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) | 0;
    return (state >>> 0) / 4_294_967_296;
  };
  return () => uniform() + uniform() + uniform() + uniform() - 2;
}

/**
 * Keeps the middle of one octave of a sound. Six passes of a band-pass filter stop
 * a slow band from leaking into a fast one, which would spoil the known answer.
 */
function octave(sound: Float64Array, hz: number) {
  const turn = (2 * Math.PI * hz) / SAMPLE_RATE;
  const alpha = Math.sin(turn) * Math.SQRT1_2;
  const gain = alpha / (1 + alpha);
  const a1 = (-2 * Math.cos(turn)) / (1 + alpha);
  const a2 = (1 - alpha) / (1 + alpha);
  for (let pass = 0; pass < 6; pass++) {
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let i = 0; i < sound.length; i++) {
      const x = sound[i];
      const y = gain * (x - x2) - a1 * y1 - a2 * y2;
      [x2, x1, y2, y1] = [x1, x, y1, y];
      sound[i] = y;
    }
  }
  return sound;
}

/** Claps in a room that fades in exactly `times`, with a little background noise. */
function recordClaps(times: Bands, seed: number) {
  const noise = noiseSource(seed);
  const gap = SECONDS_APART * SAMPLE_RATE;
  const samples = new Float32Array((CLAPS + 0.5) * gap);
  for (let clap = 0; clap < CLAPS; clap++) {
    const start = Math.round((clap + 0.25) * gap);
    BANDS.forEach((hz, band) => {
      const sound = octave(Float64Array.from({ length: gap }, noise), hz);
      for (let i = 0; i < gap; i++) {
        // 10 ** (-3 * t / T) is 60 dB quieter after T seconds.
        const fade = 10 ** ((-3 * i) / SAMPLE_RATE / times[band]);
        samples[start + i] += sound[i] * fade;
      }
    });
  }
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  for (let i = 0; i < samples.length; i++) {
    samples[i] = (samples[i] / peak) * 0.5 + noise() * 0.0002;
  }
  return samples;
}

/** Saves a recording the way an iPhone does, if this computer can. */
function saveRecording(folder: string, samples: Float32Array) {
  mkdirSync(folder, { recursive: true });
  const wav = path.join(folder, "New Recording.wav");
  writeWav(wav, samples, SAMPLE_RATE);
  if (!isInstalled("ffmpeg", "-version")) return wav;
  const m4a = path.join(folder, "New Recording.m4a");
  execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", wav, "-c:a", "aac", "-b:a", "128k", "-metadata", `creation_time=${new Date().toISOString()}`, m4a],
  );
  rmSync(wav);
  return m4a;
}

/** Runs one real command, shows what it prints, and checks how it ends. */
function run(root: string, expected: "works" | "is refused", ...args: string[]) {
  console.log(`\n$ npm run real-room -- ${args.join(" ")}`);
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["--import", HOOKS, SCRIPT, ...args],
    { cwd: root, encoding: "utf8" },
  );
  const output = `${stdout}${stderr}`;
  console.log(output.trimEnd().replace(/^/gm, "  | "));
  if ((status === 0) !== (expected === "works")) {
    throw new Error(`Expected that this ${expected}: ${args.join(" ")}`);
  }
  return output;
}

function expectText(output: string, text: string) {
  if (!output.includes(text)) throw new Error(`Expected the words: ${text}`);
}

function checkReading(file: string, known: Bands) {
  const { reverbTimes } = JSON.parse(readFileSync(file, "utf8")) as Measurement;
  console.log("\nKnown answer against the clap reading:");
  BANDS.forEach((hz, band) => {
    const read = reverbTimes[band];
    if (read === null) throw new Error(`No reading at ${hz} Hz.`);
    const off = read / known[band] - 1;
    console.log(
      `  ${String(hz).padStart(4)} Hz  known ${known[band].toFixed(2)} s, read ${read.toFixed(2)} s, ${(off * 100).toFixed(1)}% off`,
    );
    if (Math.abs(off) > READING_MARGIN) {
      throw new Error(`The reading at ${hz} Hz is too far off.`);
    }
  });
}

export function dryRun() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "MADE-UP-room-")));
  const git = (args: string[], minutesAgo = 0) => {
    const date = new Date(Date.now() - minutesAgo * 60_000).toISOString();
    execFileSync("git", ["-C", root, ...args], {
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      stdio: "ignore",
    });
  };
  const commit = (message: string, minutesAgo = 0) => {
    git(["add", "."]);
    git(["commit", "--no-verify", "-m", message], minutesAgo);
  };
  const at = (...names: string[]) => path.join(root, ...names);

  console.log(`MADE-UP DATA, in ${root}`);
  try {
    git(["init"]);
    git(["config", "user.name", "Dry run"]);
    git(["config", "user.email", "dry-run@example.invalid"]);
    git(["config", "commit.gpgsign", "false"]);
    writeFileSync(at(".gitignore"), "recordings/\n");

    console.log("\n== 1. A blank room.json is refused ==");
    run(root, "works", "new", "good");
    run(root, "is refused", "predict", "good");

    console.log("\n== 2. Bare room, then the prediction ==");
    writeFileSync(at("good", "room.json"), JSON.stringify(TEST, null, 2));
    saveRecording(at("good", "recordings", "bare"), recordClaps(BARE, 1));
    run(root, "works", "measure", "good", "bare");
    checkReading(at("good", "bare.json"), BARE);
    run(root, "works", "predict", "good");

    console.log("\n== 3. Treated claps are refused before the commit ==");
    cpSync(at("good"), at("late"), { recursive: true });
    saveRecording(at("late", "recordings", "treated"), recordClaps(TREATED, 2));
    run(root, "is refused", "measure", "late", "treated");
    rmSync(at("late"), { recursive: true });

    console.log("\n== 4. The prediction is committed, then the room is measured ==");
    cpSync(at("good"), at("weak"), { recursive: true });
    // An hour ago, because hanging blankets takes time that a dry run does not.
    commit("Made-up predictions", 60);
    saveRecording(at("good", "recordings", "treated"), recordClaps(TREATED, 3));
    run(root, "works", "measure", "good", "treated");
    checkReading(at("good", "treated.json"), TREATED);
    commit("Made-up measurement");
    expectText(run(root, "works", "compare", "good"), "PASS.");

    console.log("\n== 5. Weak blankets are reported as a plain miss ==");
    saveRecording(at("weak", "recordings", "treated"), recordClaps(WEAK, 4));
    run(root, "works", "measure", "weak", "treated");
    const miss = run(root, "works", "compare", "weak");
    expectText(miss, "MISS.");
    expectText(miss, "The app predicts the direction of change.");

    console.log("\n== 6. A prediction changed afterwards is refused ==");
    const prediction = at("good", "prediction.json");
    writeFileSync(
      prediction,
      readFileSync(prediction, "utf8").replace('"middle"', '"middle" '),
    );
    run(root, "is refused", "compare", "good");
    commit("Change the made-up prediction");
    run(root, "is refused", "compare", "good");
    run(root, "is refused", "predict", "good");

    console.log("\nDry run finished. Every step did what it should.");
  } finally {
    rmSync(root, { recursive: true });
  }
}
