/**
 * Turns a room into sound. An impulse response is what a listener hears after
 * one sharp click, and applying it to a dry voice puts that voice in the room.
 *
 * The timing and strength of the echoes come from the same rays, absorption, and
 * scattering as `simulate`. The rays give energy, not a waveform, so the echoes
 * are made of noise that is shaped to carry that energy in each band. This is
 * the usual way to listen to a ray-traced room.
 */

import type { Room } from "@/room";
import { AIR_ABSORPTION, BANDS } from "./absorption";
import { complex, fft, inverseFft, sizeFor } from "./impulse-fft";
import {
  DEFAULT_RAYS,
  simulate,
  SPEED_OF_SOUND,
  STEP_SECONDS,
  traceEchoes,
  type Listener,
  type Panel,
  type Point,
} from "./simulate";

/** Samples per second for everything here. Browsers convert it if they differ. */
export const SAMPLE_RATE = 48_000;
const SAMPLES_PER_STEP = SAMPLE_RATE * STEP_SECONDS;

/**
 * Where the talker and the listener are, in the room's own axes: x from the left
 * wall, y from the front wall, z from the floor.
 *
 * The talker stands near the front wall, a little left of the middle, and the
 * listener sits towards the back, a little right of it. Neither is on a center
 * line, where a box-shaped room is at its least typical. Heights are a standing
 * mouth and a seated ear, and are lowered under a very low ceiling.
 */
export function listeningPlaces({ width, length, height }: Room): {
  talker: Point;
  listener: Point;
} {
  return {
    talker: { x: 0.4 * width, y: 0.2 * length, z: Math.min(1.5, 0.7 * height) },
    listener: { x: 0.6 * width, y: 0.7 * length, z: Math.min(1.2, 0.6 * height) },
  };
}

/** A ball large enough to catch plenty of rays, and clear of every surface. */
function ballAround({ x, y, z }: Point, room: Room): Listener {
  const { width, length, height } = room;
  const nearest = Math.min(x, width - x, y, length - y, z, height - z);
  const wanted = 0.08 * Math.cbrt(width * length * height);
  return { x, y, z, radius: Math.min(wanted, 0.9 * nearest) };
}

/**
 * One listener is passed by few rays, and soft panels use rays up quickly, so
 * this needs more of them than `simulate` does: about 10 million bounces in all.
 * A ray is followed for about 30 dB, and crosses 4 x volume / area per bounce.
 */
function raysFor({ width, length, height }: Room, reverbTime: number) {
  const volume = width * length * height;
  const area = 2 * (width * length + height * (width + length));
  const meters = Math.max(0.05, reverbTime / 2) * SPEED_OF_SOUND;
  const bounces = (meters * area) / (4 * volume);
  return Math.round(Math.min(400_000, Math.max(DEFAULT_RAYS, 1e7 / bounces)));
}

/** Echoes are cut once what remains is this far below all of them, in dB. */
const CUT_DB = 60;
/** Energy is smoothed over about this many steps on each side. */
const SMOOTHING = 5;

/** Echo energy by step in each band, smoothed, with the air's share taken off. */
function echoEnergy(
  room: Room,
  panels: readonly Panel[],
  talker: Point,
  listener: Point,
  firstStep: number,
  rays: number,
) {
  const heard = traceEchoes(
    room,
    panels,
    talker,
    ballAround(listener, room),
    rays,
  );
  const steps = heard.length / 4;
  return BANDS.map((_, band) => {
    // All sound travels at one speed, so the air can be applied afterwards.
    const dbPerStep =
      (AIR_ABSORPTION.values[band] / 1000) * SPEED_OF_SOUND * STEP_SECONDS;
    const energy = new Float64Array(steps);
    let last = 0;
    for (let i = firstStep; i < steps; i++) {
      const value = heard[i * 4 + band] * 10 ** ((-dbPerStep * i) / 10);
      if (value === 0) continue;
      for (let k = 1 - SMOOTHING; k < SMOOTHING; k++) {
        // No echo comes before the voice, so that side is folded back.
        const at = firstStep + Math.abs(i + k - firstStep);
        const weight = (SMOOTHING - Math.abs(k)) / (SMOOTHING * SMOOTHING);
        if (at < steps) energy[at] += value * weight;
      }
      last = i;
    }

    const cut = energy.reduce((sum, e) => sum + e, 0) * 10 ** (-CUT_DB / 10);
    let end = Math.min(steps, last + SMOOTHING);
    for (let toCome = 0; end > 0; end--) {
      toCome += energy[end - 1];
      if (toCome > cut) break;
    }
    return energy.subarray(0, end);
  });
}

/** mulberry32, from -1 up to 1. The seed is fixed, so every room shares one noise. */
function whiteNoise(length: number, size: number) {
  const noise = complex(size);
  let state = 20_270_105;
  for (let i = 0; i < length; i++) {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    noise.re[i] = ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  }
  return noise;
}

/**
 * The simulator has no values below 354 Hz or above 5657 Hz, but a voice does.
 * Each end is given its own noise, which follows the nearest band.
 */
const EDGES = [...BANDS.map((hz) => hz / Math.SQRT2), BANDS[3] * Math.SQRT2];
const NOISE_BAND = [0, 0, 1, 2, 3, 3];

/** How much of `hz` lies above an edge, with a soft step a sixth of an octave wide. */
function above(hz: number, edge: number) {
  const octaves = Math.log2(Math.max(hz, 1e-9) / edge);
  const t = Math.min(1, Math.max(0, octaves * 6 + 0.5));
  return t * t * (3 - 2 * t);
}

/** The share of `hz` in each part of the noise. The shares always add up to 1. */
function shares(hz: number) {
  const steps = [1, ...EDGES.map((edge) => above(hz, edge)), 0];
  return NOISE_BAND.map((_, part) => steps[part] - steps[part + 1]);
}

/** White noise split into the parts that `NOISE_BAND` lists. */
function noiseParts(length: number) {
  const size = sizeFor(length);
  const spectrum = whiteNoise(length, size);
  fft(spectrum);
  // Two real signals fit in one complex one, which halves the work.
  const pairs = [0, 2, 4].map((part) => ({ part, signal: complex(size) }));
  for (let i = 0; i < size; i++) {
    const share = shares((Math.min(i, size - i) * SAMPLE_RATE) / size);
    for (const { part, signal } of pairs) {
      const a = share[part];
      const b = share[part + 1];
      signal.re[i] = spectrum.re[i] * a - spectrum.im[i] * b;
      signal.im[i] = spectrum.im[i] * a + spectrum.re[i] * b;
    }
  }
  return pairs.flatMap(({ signal }) => {
    inverseFft(signal);
    return [signal.re, signal.im];
  });
}

/** Share of all frequencies, by power, that each part of the noise covers. */
const PART_POWER = (() => {
  const points = 4096;
  const power = NOISE_BAND.map(() => 0);
  for (let i = 0; i < points; i++) {
    shares(((i + 0.5) / points) * (SAMPLE_RATE / 2)).forEach((share, part) => {
      power[part] += (share * share) / points;
    });
  }
  return power;
})();

/** Noise comes and goes by chance. Its power is evened out over this long. */
const EVEN_SECONDS = 0.02;

/**
 * Scales noise so that each step carries the energy it is given, and adds it to
 * `out`. The chance part is divided out because the rays already say how much
 * energy arrives, and because it would change the reverb time by several percent.
 */
function addShaped(
  out: Float32Array,
  noise: Float64Array,
  power: number,
  energy: Float64Array,
  from: number,
) {
  const reach = Math.round((EVEN_SECONDS * SAMPLE_RATE) / 2);
  const end = Math.min(out.length, energy.length * SAMPLES_PER_STEP);
  const sums = new Float64Array(out.length + 1);
  for (let i = 0; i < out.length; i++) sums[i + 1] = sums[i] + noise[i] ** 2;
  for (let i = from; i < end; i++) {
    const a = Math.max(0, i - reach);
    const b = Math.min(out.length, i + reach);
    const actual = (sums[b] - sums[a]) / (b - a);
    // A straight line between steps, so that there are no clicks.
    const place = Math.max(0, i / SAMPLES_PER_STEP - 0.5);
    const step = Math.floor(place);
    const next = energy[step + 1] ?? 0;
    const level = energy[step] + (next - energy[step]) * (place - step);
    out[i] += noise[i] * Math.sqrt((level * power) / (SAMPLES_PER_STEP * actual));
  }
}

/**
 * What the listener hears after a click by the talker, at `SAMPLE_RATE`.
 * A value of 1 is the click as heard 1 m away. Rooms are never evened out, so
 * one room's response can be compared directly with another's.
 *
 * `reverbTime` only sets how many rays to use. Pass it if it is already known.
 */
export function impulseResponse(
  room: Room,
  panels: readonly Panel[] = [],
  reverbTime = simulate(room, panels).reverbTime,
) {
  const { talker, listener } = listeningPlaces(room);
  const meters = Math.hypot(
    talker.x - listener.x,
    talker.y - listener.y,
    talker.z - listener.z,
  );
  const direct = Math.round((meters / SPEED_OF_SOUND) * SAMPLE_RATE);
  const firstStep = Math.floor(direct / SAMPLES_PER_STEP);
  const rays = raysFor(room, reverbTime);
  const bands = echoEnergy(room, panels, talker, listener, firstStep, rays);
  const steps = Math.max(firstStep + 1, ...bands.map(({ length }) => length));

  const response = new Float32Array(steps * SAMPLES_PER_STEP);
  noiseParts(response.length).forEach((noise, part) => {
    const energy = bands[NOISE_BAND[part]];
    addShaped(response, noise, PART_POWER[part], energy, direct + 1);
  });
  // The voice itself gets weaker with distance, and the air takes almost none.
  response[direct] += 1 / meters;
  return response;
}
