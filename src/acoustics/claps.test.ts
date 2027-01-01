import { describe, expect, it } from "vitest";
import { analyzeClaps, type ClapReading } from "./claps";
import { evenClaps, noiseSource, recordClaps, type Recording } from "./claps-signal";

const RATE = 48_000;

/** Five claps in a 1.2 s room with a quiet background, unless told otherwise. */
function read(changes: Partial<Recording> = {}, edit = (samples: Float32Array) => samples) {
  const recording = { claps: evenClaps(5), seconds: 1.2, snr: 50, ...changes };
  return analyzeClaps(edit(recordClaps(recording)), recording.sampleRate ?? RATE);
}

/** How far the headline is from the truth, as a share of it. */
function missBy(reading: ClapReading, seconds: number) {
  if (!reading.ok) throw new Error(`Refused: ${reading.refusal}`);
  if (reading.reverbTime === null) throw new Error("No headline number");
  return Math.abs(reading.reverbTime / seconds - 1);
}

const refusal = (reading: ClapReading) =>
  reading.ok ? `read ${reading.reverbTime} s` : reading.refusal;

describe("reads a known fade within 5%", () => {
  it.each([50, 40, 35])("1.2 s at %i dB over the noise", (snr) => {
    for (const seed of [1, 2, 3]) {
      expect(missBy(read({ snr, seed }), 1.2)).toBeLessThan(0.05);
    }
  });

  it.each([0.3, 0.6, 3])("%s s", (seconds) => {
    for (const snr of [50, 35]) {
      const reading = read({ seconds, snr, claps: evenClaps(5, 4) });
      expect(missBy(reading, seconds)).toBeLessThan(0.05);
    }
  });

  it.each([44_100, 48_000, 16_000])("recorded at %i Hz", (sampleRate) => {
    expect(missBy(read({ sampleRate }), 1.2)).toBeLessThan(0.05);
  });

  it("with claps of different loudness", () => {
    const gains = [1, 0.25, 0.5, 0.9, 0.35];
    const claps = evenClaps(5).map((clap, i) => ({ ...clap, gain: gains[i] }));
    const reading = read({ claps });
    expect(reading.clapsHeard).toBe(5);
    expect(missBy(reading, 1.2)).toBeLessThan(0.05);
  });

  it("when the clapper is close, so the direct sound is strong", () => {
    expect(missBy(read({ direct: 10 }), 1.2)).toBeLessThan(0.05);
  });

  it("over a low hum, which is outside the bands", () => {
    const reading = read({}, (samples) =>
      samples.map((v, i) => v / 2 + 0.1 * Math.sin((2 * Math.PI * 60 * i) / RATE)),
    );
    expect(missBy(reading, 1.2)).toBeLessThan(0.05);
  });
});

it("gives every band, and how much the claps differ", () => {
  const reading = read();
  if (!reading.ok) throw new Error(reading.message);
  expect(reading.bands.map((band) => band.hz)).toEqual([500, 1000, 2000, 4000]);
  for (const band of reading.bands) {
    if (band.seconds === null) throw new Error(band.refusal);
    expect(Math.abs(band.seconds / 1.2 - 1)).toBeLessThan(0.1);
    expect(band.claps).toBe(5);
    expect(band.spread).toBeGreaterThan(0);
  }
  expect(reading.spread).toBeGreaterThan(0);
  expect(reading.spread).toBeLessThan(0.1);
});

describe("names the bands it cannot read", () => {
  it("gives no headline when low-pitched noise hides 500 Hz", () => {
    const noise = noiseSource(7);
    let rumble = 0;
    const reading = read({ snr: 80, direct: 10 }, (samples) =>
      samples.map((v) => {
        rumble = rumble * 0.995 + noise();
        return v + rumble * 0.0002;
      }),
    );
    if (!reading.ok) throw new Error(reading.message);
    expect(reading.bands[0]).toEqual({ hz: 500, seconds: null, refusal: "too-noisy" });
    expect(reading.bands[3].seconds).toBeCloseTo(1.2, 1);
    expect(reading.reverbTime).toBeNull();
    expect(reading.spread).toBeNull();
  });

  it("keeps the headline when only 4000 Hz was not recorded", () => {
    const reading = read({ sampleRate: 8_000 });
    if (!reading.ok) throw new Error(reading.message);
    expect(reading.bands[3]).toEqual({ hz: 4000, seconds: null, refusal: "not-recorded" });
    expect(missBy(reading, 1.2)).toBeLessThan(0.05);
  });
});

describe("refuses", () => {
  it.each([25, 20, 15])("noise only %i dB below the claps", (snr) => {
    for (const seconds of [0.3, 1.2, 3]) {
      expect(refusal(read({ seconds, snr }))).toBe("too-noisy");
    }
  });

  it("claps lost in the noise", () => {
    expect(refusal(read({ snr: 5 }))).toBe("too-few-claps");
  });

  it("fewer than four claps", () => {
    const reading = read({ claps: evenClaps(3) });
    expect(refusal(reading)).toBe("too-few-claps");
    expect(reading.clapsHeard).toBe(3);
  });

  it.each([
    ["nothing at all", new Float32Array(0)],
    ["digital silence", new Float32Array(5 * RATE)],
    ["steady noise", recordClaps({ claps: [], seconds: 1, snr: 20, length: 10 })],
  ])("a recording of %s", (_, samples) => {
    expect(refusal(analyzeClaps(samples, RATE))).toBe("too-few-claps");
  });

  it("claps too close together", () => {
    expect(refusal(read({ claps: evenClaps(8, 0.4) }))).toBe("too-close");
  });

  it("a recording stopped right after the fourth clap", () => {
    expect(refusal(read({ claps: evenClaps(4), length: 10.4 }))).toBe("too-close");
  });

  it("clipped claps, even when the volume was lowered afterwards", () => {
    const clip = (samples: Float32Array) =>
      samples.map((v) => Math.max(-1, Math.min(1, v * 10)));
    expect(refusal(read({}, clip))).toBe("clipped");
    expect(refusal(read({}, (s) => clip(s).map((v) => v * 0.3)))).toBe("clipped");
  });

  it("a recorder that mutes quiet sounds", () => {
    const reading = read({ snr: 60 }, (samples) => {
      let loudness = 0;
      return samples.map((v) => {
        loudness = Math.max(Math.abs(v), loudness * Math.exp(-1 / (RATE * 0.01)));
        return loudness < 0.01 ? 0 : v;
      });
    });
    expect(refusal(reading)).toBe("uneven");
  });

  it("long bursts of sound, such as speech", () => {
    const noise = noiseSource(3);
    const reading = read({}, (samples) =>
      samples.map((_, i) => {
        const t = (i / RATE) % 3;
        const level = t < 0.4 ? 0.1 : 0.1 * 10 ** ((-3 * (t - 0.4)) / 1.2);
        return noise() * (i < RATE ? 0 : level) + noise() * 0.0003;
      }),
    );
    expect(refusal(reading)).toBe("uneven");
  });

  it("claps that disagree with each other", () => {
    const fades = [0.5, 1.5, 0.6, 1.4, 0.5];
    const reading = read({}, (samples) => {
      fades.forEach((seconds, i) => {
        const one = recordClaps({ claps: [{ at: 1 }], seconds, snr: 50, seed: i });
        samples.set(one.subarray(RATE), (1 + i * 3) * RATE);
      });
      return samples;
    });
    expect(refusal(reading)).toBe("uneven");
  });

  it("with advice, never just a code", () => {
    const reading = read({ claps: evenClaps(2) });
    expect(reading).toMatchObject({ ok: false, message: expect.stringMatching(/Clap at least 4/) });
  });
});
