/** Reads a real room's reverb time from a recording of hand claps. */

import { BANDS } from "./absorption";
import { reverbTime } from "./decay";

/** Why a clap, a band, or a whole recording gave no number. */
export type Refusal =
  | "too-few-claps"
  | "too-noisy"
  | "clipped"
  | "too-close"
  | "uneven"
  | "not-recorded";

export type BandReading = { hz: (typeof BANDS)[number] } & (
  | {
      /** Seconds for the sound to fade by 60 dB, averaged over the claps. */
      seconds: number;
      /** Standard deviation between claps, in seconds. */
      spread: number;
      /** How many claps were averaged. */
      claps: number;
    }
  | { seconds: null; refusal: Refusal }
);

export type ClapReading =
  | {
      ok: true;
      /** Claps heard in the recording, including any that were not used. */
      clapsHeard: number;
      /** One entry for each of `BANDS`, in order. At least one has a number. */
      bands: BandReading[];
      /**
       * The headline number: the average of 500, 1000, and 2000 Hz, in seconds.
       * `null` when any of the three has no number, because an average of fewer
       * bands cannot be compared with the simulator's.
       */
      reverbTime: number | null;
      /** Standard deviation of the headline between claps, in seconds. */
      spread: number | null;
    }
  | { ok: false; clapsHeard: number; refusal: Refusal; message: string };

export const MIN_CLAPS = 4;

/** What went wrong, and what the person can do about it. */
export const REFUSAL_MESSAGES: Record<Refusal, string> = {
  "too-few-claps": `Fewer than ${MIN_CLAPS} claps stood out from the background. Clap at least ${MIN_CLAPS} times, hard, with a pause after each one.`,
  "too-noisy":
    "The room was too noisy to follow the claps as they faded. Turn off fans and other noise, then clap harder, with cupped hands for a deeper sound.",
  clipped:
    "The claps were too loud for the microphone, which cut off their peaks. Move farther from the microphone, or clap more softly.",
  "too-close":
    "The claps were too close together, so one started before the last had faded. Wait about 3 seconds after each clap, and after the last one.",
  uneven:
    "The claps did not fade evenly, or did not agree with each other. Clap one at a time from the same spot, and turn off any sound enhancement in the recorder.",
  "not-recorded":
    "The recording does not hold sounds this high. Record again at a higher quality.",
};

/** The same headline bands as the simulator: 500, 1000, and 2000 Hz. */
const HEADLINE_BANDS = 3;

/** Band energy is added up over steps of about this long. */
const STEP_SECONDS = 0.001;

/** A sound starts when 5 ms is this much louder than the 50 ms before it. */
const ONSET_RATIO = 10;
const ONSET_SECONDS = 0.005;
const BEFORE_SECONDS = 0.05;
/** Reflections this soon after a sound are part of it. */
const SAME_SOUND_SECONDS = 0.05;
/** Starts this far below the claps, 20 dB, are some other sound. */
const CLAP_RATIO = 0.01;

/**
 * The fade must be followed down to -30 dB, 5 dB past the end of the T20 fit.
 * Above that, the part hidden by noise is large enough to sway the result.
 */
const MAX_HIDDEN = 1e-3;
/** Shorter fades are the clap and the filters themselves, not the room. */
const MIN_SECONDS = 0.1;
const MAX_SECONDS = 10;
/** Largest spread between claps, as a share of the average. */
const MAX_SPREAD = 0.2;

const decibels = (ratio: number) => 10 * Math.log10(ratio);

function mean(values: ArrayLike<number>, from = 0, to = values.length) {
  let sum = 0;
  for (let i = from; i < to; i++) sum += values[i];
  return sum / (to - from);
}

function deviation(values: readonly number[]) {
  const middle = mean(values);
  const squares = values.reduce((sum, v) => sum + (v - middle) ** 2, 0);
  return Math.sqrt(squares / (values.length - 1));
}

/** One second-order filter: what it does to the last three inputs and outputs. */
type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

/** From Robert Bristow-Johnson's "Audio EQ Cookbook". */
function biquad(kind: "low" | "high", hz: number, q: number, sampleRate: number): Biquad {
  const turn = (2 * Math.PI * hz) / sampleRate;
  const cos = Math.cos(turn);
  const alpha = Math.sin(turn) / (2 * q);
  const a0 = 1 + alpha;
  const edge = (kind === "low" ? 1 - cos : 1 + cos) / a0;
  return {
    b0: edge / 2,
    b1: kind === "low" ? edge : -edge,
    b2: edge / 2,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

/** These two Q values in a row make a fourth-order Butterworth filter. */
const BUTTERWORTH_Q = [0.5412, 1.3066];

/** The energy in one octave band, added up in steps of `stepSamples`. */
function bandEnergy(
  samples: Float32Array,
  sampleRate: number,
  hz: number,
  stepSamples: number,
) {
  const filters = BUTTERWORTH_Q.flatMap((q) => [
    biquad("high", hz / Math.SQRT2, q, sampleRate),
    biquad("low", hz * Math.SQRT2, q, sampleRate),
  ]);
  const signal = Float64Array.from(samples);
  for (const { b0, b1, b2, a1, a2 } of filters) {
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < signal.length; i++) {
      const x = signal[i];
      const y = b0 * x + s1;
      s1 = b1 * x - a1 * y + s2;
      s2 = b2 * x - a2 * y;
      signal[i] = y;
    }
  }
  const energy = new Float64Array(Math.floor(signal.length / stepSamples));
  for (let i = 0; i < energy.length * stepSamples; i++) {
    energy[Math.floor(i / stepSamples)] += signal[i] * signal[i];
  }
  return energy;
}

/** A sudden sound: the step it starts at, and how loud its first 5 ms is. */
type Sound = { start: number; loudness: number };

/** Finds every sudden sound, claps or not. */
function findSounds(energy: Float64Array, stepSeconds: number): Sound[] {
  const steps = (seconds: number) => Math.round(seconds / stepSeconds);
  const attack = steps(ONSET_SECONDS);
  const before = steps(BEFORE_SECONDS);
  const sameSound = steps(SAME_SOUND_SECONDS);
  // Keeps pure digital silence from making everything look like a sudden sound.
  const silence = energy.reduce((a, b) => Math.max(a, b), 0) * 1e-9;

  const sounds: Sound[] = [];
  for (let i = before; i + attack <= energy.length; i++) {
    const quiet = Math.max(silence, mean(energy, i - before, i));
    if (mean(energy, i, i + attack) <= quiet * ONSET_RATIO) continue;
    const end = Math.min(energy.length - attack, i + sameSound);
    let loudness = 0;
    for (let j = i; j <= end; j++) {
      loudness = Math.max(loudness, mean(energy, j, j + attack));
    }
    sounds.push({ start: i, loudness });
    i += sameSound + before;
  }
  return sounds;
}

/** True when the microphone or the recorder ran out of range. */
function isClipped(samples: Float32Array, from: number, to: number) {
  let peak = 0;
  for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(samples[i]));
  let nearLimit = 0;
  let flat = 0;
  for (let i = from; i < to; i++) {
    const size = Math.abs(samples[i]);
    if (size >= 0.98) nearLimit++;
    // A flat top can sit below the limit when the volume was lowered afterwards.
    const stuck = size >= peak * 0.9995 && samples[i] * samples[i - 1] > 0;
    flat = stuck ? flat + 1 : 0;
    if (nearLimit >= 4 || flat >= 3) return true;
  }
  return false;
}

/** The straight line, in dB, that the end of a fade follows into the noise. */
function fitTail(
  energy: Float64Array,
  peak: number,
  block: number,
  noise: number,
) {
  let n = 0;
  let sumT = 0;
  let sumL = 0;
  let sumTT = 0;
  let sumTL = 0;
  const levels: { at: number; level: number }[] = [];
  for (let i = peak; i + block <= energy.length; i += block) {
    const average = mean(energy, i, i + block);
    // Stop 8 dB above the noise, where it still adds little.
    if (average <= noise * 6.3) break;
    levels.push({ at: i + block / 2, level: decibels(average) });
  }
  // The last 25 dB, because a room can fade faster at first.
  const lowest = levels.at(-1)?.level ?? 0;
  for (const { at, level } of levels) {
    if (level > lowest + 25) continue;
    n++;
    sumT += at;
    sumL += level;
    sumTT += at * at;
    sumTL += at * level;
  }
  if (n < 3) return null;
  const slope = (n * sumTL - sumT * sumL) / (n * sumTT - sumT * sumT);
  if (slope >= 0) return null;
  const start = (sumL - slope * sumT) / n;
  return { slope, levelAt: (at: number) => start + slope * at };
}

/**
 * Reads one clap in one band: seconds, or why there is no number.
 *
 * Noise makes the end of a fade look longer, so the fade is cut where it meets
 * the noise, as Lundeby and others described in 1995. The steady noise is taken
 * away from what is left, and the hidden end is replaced by the line it was
 * following. Then the simulator's own `reverbTime` reads the result.
 */
function readFade(energy: Float64Array, stepSeconds: number): number | Refusal {
  const length = energy.length;
  const shortest = Math.round(0.05 / stepSeconds);
  if (length < shortest * 2) return "too-close";

  let peak = 0;
  for (let i = 1; i < length; i++) if (energy[i] > energy[peak]) peak = i;

  // Why the fade could not be followed, if it comes to that. A background 60 dB
  // down hides nothing, so the fade itself is broken. And if the sound is still
  // getting quieter at the end, the recording or the next sound cut it short.
  const half = Math.floor(length / 2);
  const quarter = Math.floor(length / 4);
  const stillFading =
    mean(energy, half + quarter) < 0.7 * mean(energy, half, half + quarter);
  const hiddenBy =
    mean(energy, half + quarter) < energy[peak] * 1e-6
      ? "uneven"
      : stillFading
        ? "too-close"
        : "too-noisy";

  // Each pass gives a better noise level, and so a better line.
  const silence = energy[peak] * 1e-12;
  let noise = Math.max(silence, mean(energy, Math.floor(length * 0.8)));
  let noiseFound = false;
  let block = Math.round(0.02 / stepSeconds);
  let line: ReturnType<typeof fitTail> = null;
  for (let pass = 0; pass < 8; pass++) {
    line = fitTail(energy, peak, block, noise);
    if (!line) return hiddenBy;
    // Long enough to hold 3 dB of fading, to average out the roughness.
    block = Math.max(5, Math.min(Math.round(-3 / line.slope), shortest * 2));
    const meets = (decibels(noise) - line.levelAt(0)) / line.slope;
    const onlyNoise = Math.ceil(meets - 5 / line.slope);
    noiseFound = onlyNoise + shortest <= length;
    noise = Math.max(
      silence,
      mean(energy, noiseFound ? onlyNoise : Math.floor(length * 0.8)),
    );
  }
  if (!line) return hiddenBy;

  const meets = (decibels(noise) - line.levelAt(0)) / line.slope;
  const cut = Math.max(1, Math.min(length, noiseFound ? Math.round(meets) : length));
  const floor = noiseFound ? noise : 0;
  // Another 40 dB of fading holds all the energy that matters.
  const fade = new Float64Array(cut + Math.ceil(-40 / line.slope));
  let total = 0;
  let hidden = 0;
  for (let i = 0; i < fade.length; i++) {
    const followed = 10 ** (line.levelAt(i) / 10);
    fade[i] = i < cut ? energy[i] - floor : followed;
    total += fade[i];
    if (i >= cut) hidden += fade[i];
  }
  if (!(hidden <= total * MAX_HIDDEN)) return hiddenBy;

  const seconds = reverbTime({ stepSeconds, energy: fade });
  if (!(seconds >= MIN_SECONDS && seconds <= MAX_SECONDS)) return "uneven";

  // A noise gate drops the sound below the line, which no room can do.
  let expected = 0;
  let heard = 0;
  for (let i = Math.max(0, Math.round(cut + 10 / line.slope)); i < cut; i++) {
    expected += 10 ** (line.levelAt(i) / 10);
    heard += fade[i];
  }
  if (heard < expected * 0.3) return "uneven";

  // A clap puts out its sound at once, so a room fades by 5 dB in a twelfth of
  // its reverb time. Speech and other long sounds take longer to get there.
  let arrived = 0;
  let at = 0;
  while (arrived < total * (1 - 10 ** -0.5)) arrived += fade[at++];
  if (at * stepSeconds > (1.5 * seconds) / 12 + 0.03) return "uneven";
  return seconds;
}

/** The reason most claps share, or the first of them in a tie. */
function mostCommon(refusals: readonly Refusal[]): Refusal {
  const count = (r: Refusal) => refusals.filter((other) => other === r).length;
  return refusals.reduce((best, r) => (count(r) > count(best) ? r : best));
}

/**
 * Measures a room from a recording of at least four claps.
 *
 * `samples` is one channel, from -1 to 1. The result has a number only for the
 * bands that can be trusted, and a reason for the others. If no band can be
 * trusted, `ok` is false and `message` says what to do about it.
 */
export function analyzeClaps(samples: Float32Array, sampleRate: number): ClapReading {
  const stepSamples = Math.max(1, Math.round(sampleRate * STEP_SECONDS));
  const stepSeconds = stepSamples / sampleRate;
  const refuse = (refusal: Refusal, clapsHeard: number): ClapReading => ({
    ok: false,
    clapsHeard,
    refusal,
    message: REFUSAL_MESSAGES[refusal],
  });

  // A band needs its top edge safely below half the sample rate.
  const energies = BANDS.map((hz) =>
    hz * Math.SQRT2 < sampleRate * 0.45
      ? bandEnergy(samples, sampleRate, hz, stepSamples)
      : null,
  );
  const everything = new Float64Array(Math.floor(samples.length / stepSamples));
  for (const energy of energies) {
    energy?.forEach((value, i) => (everything[i] += value));
  }

  const sounds = findSounds(everything, stepSeconds);
  if (sounds.length < MIN_CLAPS) return refuse("too-few-claps", sounds.length);
  // Judged against the fourth loudest, so one bang does not hide the claps.
  const loudness = sounds.map((sound) => sound.loudness).sort((a, b) => b - a);
  const isClap = (sound: Sound) =>
    sound.loudness >= loudness[MIN_CLAPS - 1] * CLAP_RATIO;
  const clapsHeard = sounds.filter(isClap).length;

  const claps = sounds.flatMap((sound, i) => {
    if (!isClap(sound)) return [];
    const start = sound.start;
    const attackEnd = start + Math.round(SAME_SOUND_SECONDS / stepSeconds);
    const end = sounds.at(i + 1)?.start ?? everything.length;
    return [{
      start,
      end,
      clipped: isClipped(
        samples,
        Math.max(1, start * stepSamples),
        Math.min(samples.length, attackEnd * stepSamples),
      ),
    }];
  });

  const perClap = energies.map((energy) =>
    claps.map((clap): number | Refusal => {
      if (!energy) return "not-recorded";
      if (clap.clipped) return "clipped";
      return readFade(energy.subarray(clap.start, clap.end), stepSeconds);
    }),
  );

  const bands = BANDS.map((hz, b): BandReading => {
    const times = perClap[b].filter((t) => typeof t === "number");
    if (times.length < MIN_CLAPS) {
      const refusals = perClap[b].filter((t) => typeof t !== "number");
      return { hz, seconds: null, refusal: mostCommon(refusals) };
    }
    const seconds = mean(times);
    const spread = deviation(times);
    return spread > seconds * MAX_SPREAD
      ? { hz, seconds: null, refusal: "uneven" }
      : { hz, seconds, spread, claps: times.length };
  });

  const refusals = bands.flatMap((band) =>
    band.seconds === null ? [band.refusal] : [],
  );
  if (refusals.length === bands.length) {
    return refuse(mostCommon(refusals), clapsHeard);
  }

  const headline = bands.slice(0, HEADLINE_BANDS).map((band) => band.seconds);
  if (!headline.every((seconds) => seconds !== null)) {
    return { ok: true, clapsHeard, bands, reverbTime: null, spread: null };
  }
  const seconds = mean(headline);
  // How far each clap is from the average, in the headline bands it was read in.
  const ratios = claps.flatMap((_, c) => {
    const own = headline.flatMap((average, b) => {
      const time = perClap[b][c];
      return typeof time === "number" ? [time / average] : [];
    });
    return own.length > 0 ? [mean(own)] : [];
  });
  return {
    ok: true,
    clapsHeard,
    bands,
    reverbTime: seconds,
    spread: deviation(ratios) * seconds,
  };
}
