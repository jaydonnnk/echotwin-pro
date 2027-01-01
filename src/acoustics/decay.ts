/** Turns a room's fading energy into the numbers people read. */

import type { Bands } from "./absorption";

/** Energy left in the room at each time step, from the moment the sound stops. */
export type Decay = { stepSeconds: number; energy: Float64Array };

/** The part of the decay that is fitted, in dB below the start. */
const FIT_START = -5;
const FIT_END = -25;

/**
 * Seconds for the sound to fade by 60 dB, from the ISO 3382 "T20" fit.
 * T20 is used because a phone recording of a clap rarely has the quiet
 * background that the longer T30 fit needs, and the two must be comparable.
 */
export function reverbTime({ stepSeconds, energy }: Decay) {
  // Schroeder's backward integral: all the energy still to come.
  const toCome = new Float64Array(energy.length);
  for (let i = energy.length - 2; i >= 0; i--) {
    toCome[i] = toCome[i + 1] + (energy[i] + energy[i + 1]) / 2;
  }

  let n = 0;
  let sumT = 0;
  let sumL = 0;
  let sumTT = 0;
  let sumTL = 0;
  for (let i = 0; i < toCome.length && toCome[i] > 0; i++) {
    const level = 10 * Math.log10(toCome[i] / toCome[0]);
    if (level > FIT_START) continue;
    if (level < FIT_END) break;
    const t = i * stepSeconds;
    n++;
    sumT += t;
    sumL += level;
    sumTT += t * t;
    sumTL += t * level;
  }
  // The sound was gone within a step or two.
  if (n < 2) return 0;
  const dbPerSecond = (n * sumTL - sumT * sumL) / (n * sumTT - sumT * sumT);
  return -60 / dbPerSecond;
}

/** How fast speech gets louder and softer, in Hz, as IEC 60268-16 samples it. */
const MODULATION_HZ = [
  0.63, 0.8, 1, 1.25, 1.6, 2, 2.5, 3.15, 4, 5, 6.3, 8, 10, 12.5,
];

/**
 * IEC 60268-16 Table A.1 weights for 500, 1000, 2000, and 4000 Hz, as quoted in
 * https://news-sv.aij.or.jp/kankyo/s24/benchmark/a21/a21.html
 * The full index also uses 125, 250, and 8000 Hz, which are not simulated, so
 * the result is divided by the total weight of these four.
 */
const BAND_WEIGHTS: Bands = [0.23, 0.233, 0.309, 0.224];
const OVERLAP_WEIGHTS = [0.065, 0.011, 0.047];
const TOTAL_WEIGHT =
  BAND_WEIGHTS.reduce((sum, w) => sum + w, 0) -
  OVERLAP_WEIGHTS.reduce((sum, w) => sum + w, 0);

/** How well one band keeps the rhythm of speech: 0 is not at all, 1 is fully. */
function transferIndex({ stepSeconds, energy }: Decay) {
  let end = energy.length;
  while (end > 0 && energy[end - 1] === 0) end--;

  let sum = 0;
  for (const hz of MODULATION_HZ) {
    // Turning a point by a fixed angle each step avoids a sine per step.
    const turn = 2 * Math.PI * hz * stepSeconds;
    const turnX = Math.cos(turn);
    const turnY = Math.sin(turn);
    let x = 1;
    let y = 0;
    let total = energy[0] / 2;
    let re = total;
    let im = 0;
    for (let i = 1; i < end; i++) {
      const next = x * turnX - y * turnY;
      y = x * turnY + y * turnX;
      x = next;
      total += energy[i];
      re += energy[i] * x;
      im += energy[i] * y;
    }
    const kept = Math.min(1, Math.hypot(re, im) / total);
    const snr = 10 * Math.log10(kept / (1 - kept));
    sum += (Math.min(15, Math.max(-15, snr)) + 15) / 30;
  }
  return sum / MODULATION_HZ.length;
}

/** Speech transmission index, 0 to 1, as if the room had no background noise. */
export function speechIndex(decays: readonly Decay[]) {
  const bands = decays.map(transferIndex);
  const weighted = bands.reduce((sum, mti, i) => sum + BAND_WEIGHTS[i] * mti, 0);
  const overlap = OVERLAP_WEIGHTS.reduce(
    (sum, w, i) => sum + w * Math.sqrt(bands[i] * bands[i + 1]),
    0,
  );
  return (weighted - overlap) / TOTAL_WEIGHT;
}
