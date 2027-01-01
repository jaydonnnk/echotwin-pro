import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { isInstalled, parseWav, readRecording, writeWav } from "../../scripts/real-room-audio";

const SAMPLE_RATE = 48_000;
const tone = (hz: number) =>
  Float32Array.from({ length: SAMPLE_RATE }, (_, i) =>
    Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE) / 2,
  );

/** The real commands, on made-up recordings, in a temporary Git repository. */
it("runs the whole test with a known answer", { timeout: 120_000 }, async () => {
  const { stdout } = await promisify(execFile)("npm", ["run", "-s", "real-room", "--", "dry-run"]);
  expect(stdout).toContain("Every step did what it should.");
});

it("keeps recordings out of Git, and lets the numbers in", () => {
  const ignored = (file: string) => {
    try {
      execFileSync("git", ["check-ignore", "-q", `real-room/garage/${file}`]);
      return true;
    } catch {
      return false;
    }
  };
  expect(ignored("recordings/bare/Claps.m4a")).toBe(true);
  expect(ignored("New Recording.M4A")).toBe(true);
  expect(ignored("prediction.json")).toBe(false);
});

const inFolder = (work: (folder: string) => void) => {
  const folder = mkdtempSync(path.join(tmpdir(), "MADE-UP-audio-"));
  try {
    work(folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
};

it("reads back the WAV files it writes, and no other bytes", () =>
  inFolder((folder) => {
    const file = path.join(folder, "tone.wav");
    writeWav(file, tone(440), SAMPLE_RATE);
    const { samples, sampleRate } = readRecording(file);
    expect(sampleRate).toBe(SAMPLE_RATE);
    expect(samples).toEqual(tone(440));
    expect(parseWav(Buffer.from("not a recording"))).toBeNull();
  }));

it.skipIf(!isInstalled("ffmpeg", "-version"))(
  "reads the first channel of a stereo .m4a, and its recording time",
  () =>
    inFolder((folder) => {
      const file = path.join(folder, "Stereo.m4a");
      const wav = path.join(folder, "tone.wav");
      writeWav(wav, tone(440), SAMPLE_RATE);
      // The second channel is upside down, so mixing the two would leave silence.
      execFileSync("ffmpeg", [
        "-v", "error", "-i", wav, "-af", "pan=stereo|c0=c0|c1=-1*c0",
        "-metadata", "creation_time=2026-12-31T04:05:06Z", file,
      ]);
      const { samples, sampleRate, recordedAt, timeSource } = readRecording(file);
      expect(sampleRate).toBe(SAMPLE_RATE);
      expect(Math.max(...samples.slice(10_000, 20_000))).toBeGreaterThan(0.4);
      expect(recordedAt.toISOString()).toBe("2026-12-31T04:05:06.000Z");
      expect(timeSource).toBe("recording");
    }),
);
