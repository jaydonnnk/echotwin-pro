/** Puts one dry voice in two rooms, so that they can be compared fairly. */

import type { Room } from "@/room";
import { impulseResponse, SAMPLE_RATE } from "./impulse";
import { complex, fft, inverseFft, sizeFor } from "./impulse-fft";
import { simulate, type Panel } from "./simulate";

/** The loudest sample of the two sounds, which leaves 1 dB before clipping. */
export const PEAK = 0.89;
/** Longer clips are cut, to keep the work and the memory small on a phone. */
const MAX_VOICE_SECONDS = 30;
/** The sounds end once both rooms are this far below the loudest moment, in dB. */
const SILENCE_DB = -60;

/** Seconds between two values in a list of levels. */
export const LEVEL_SECONDS = 0.01;
const LEVEL_SAMPLES = LEVEL_SECONDS * SAMPLE_RATE;
/** Levels are averaged over this many of those, which is 30 ms. */
const LEVEL_SPAN = 3;

export type Sounds = {
  bare: Float32Array<ArrayBuffer>;
  treated: Float32Array<ArrayBuffer>;
  /** The one volume for both sounds. They are not scaled yet. */
  gain: number;
  /** Loudness over time in dB, where 0 is the loudest moment of either room. */
  levels: { bare: Float32Array; treated: Float32Array };
};

export type Comparison = {
  /** Modeled reverb times in seconds, from `simulate`. */
  reverbTimes: { bare: number; treated: number };
  /** `null` if there is no voice to play. */
  sounds: Sounds | null;
};

/** The voice as heard through each of two impulse responses. */
function inBothRooms(voice: Float32Array, a: Float32Array, b: Float32Array) {
  const length = voice.length + Math.max(a.length, b.length);
  const size = sizeFor(length);
  const dry = complex(size);
  dry.re.set(voice);
  fft(dry);
  // The two responses travel as one complex signal, and come out separately.
  const wet = complex(size);
  wet.re.set(a);
  wet.im.set(b);
  fft(wet);
  for (let i = 0; i < size; i++) {
    const re = wet.re[i] * dry.re[i] - wet.im[i] * dry.im[i];
    wet.im[i] = wet.re[i] * dry.im[i] + wet.im[i] * dry.re[i];
    wet.re[i] = re;
  }
  inverseFft(wet);
  return [wet.re.subarray(0, length), wet.im.subarray(0, length)] as const;
}

/** Average power around each moment. */
function powerOverTime(sound: Float64Array) {
  const blocks = new Float64Array(Math.ceil(sound.length / LEVEL_SAMPLES));
  sound.forEach((value, i) => {
    blocks[Math.floor(i / LEVEL_SAMPLES)] += value * value;
  });
  const reach = (LEVEL_SPAN - 1) / 2;
  return blocks.map((_, i) => {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += blocks[i + k] ?? 0;
    return sum;
  });
}

const peakOf = (sound: Float64Array) =>
  sound.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);

/** `null` for a clip that is silent. */
export function soundsIn(
  voice: Float32Array,
  bareResponse: Float32Array,
  treatedResponse: Float32Array,
): Sounds | null {
  const [bare, treated] = inBothRooms(
    voice.subarray(0, MAX_VOICE_SECONDS * SAMPLE_RATE),
    bareResponse,
    treatedResponse,
  );
  const peak = Math.max(peakOf(bare), peakOf(treated));
  if (!(peak > 1e-6)) return null;

  const powers = [powerOverTime(bare), powerOverTime(treated)];
  const loudest = Math.max(...powers.map((list) => list.reduce((a, b) => Math.max(a, b))));
  const quiet = loudest * 10 ** (SILENCE_DB / 10);
  const last = Math.max(
    ...powers.map((list) => list.findLastIndex((power) => power > quiet)),
  );
  const [bareLevels, treatedLevels] = powers.map((list) =>
    Float32Array.from(list.subarray(0, last + 1), (power) =>
      Math.max(SILENCE_DB, 10 * Math.log10(power / loudest)),
    ),
  );
  const end = (last + 1) * LEVEL_SAMPLES;
  return {
    bare: Float32Array.from(bare.subarray(0, end)),
    treated: Float32Array.from(treated.subarray(0, end)),
    gain: PEAK / peak,
    levels: { bare: bareLevels, treated: treatedLevels },
  };
}

/** Scores a room with and without panels, and puts the voice in both. */
export function compareRooms(
  room: Room,
  panels: readonly Panel[],
  voice: Float32Array | null,
): Comparison {
  const bare = simulate(room).reverbTime;
  const treated = simulate(room, panels).reverbTime;
  return {
    reverbTimes: { bare, treated },
    sounds:
      voice &&
      soundsIn(
        voice,
        impulseResponse(room, [], bare),
        impulseResponse(room, panels, treated),
      ),
  };
}
