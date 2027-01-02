/** Builds clap recordings with a known reverb time, for the tests. */

export type Clap = {
  /** When it happens, in seconds. */
  at: number;
  /** How loud it is: 1 is the normal level. */
  gain?: number;
};

export type Recording = {
  claps: readonly Clap[];
  /** The true reverb time, in seconds. */
  seconds: number;
  /** Level of the start of the fade over the background noise, in dB. */
  snr: number;
  sampleRate?: number;
  /** Total length, in seconds. By default, 3 seconds after the last clap. */
  length?: number;
  /** Level of the direct sound over the start of the fade, in dB. */
  direct?: number;
  seed?: number;
};

/** Bell-curve random numbers from a fixed seed, by the Box-Muller method. */
export function noiseSource(seed: number) {
  let state = seed | 0;
  const random = () => {
    // mulberry32, as in the simulator.
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

/** Evenly spaced claps, the first after one second of quiet. */
export const evenClaps = (count: number, apart = 3): Clap[] =>
  Array.from({ length: count }, (_, i) => ({ at: 1 + i * apart }));

/** Each clap is noise that fades evenly, which is how a large room sounds. */
export function recordClaps({
  claps,
  seconds,
  snr,
  sampleRate = 48_000,
  length = Math.max(0, ...claps.map((clap) => clap.at)) + 3,
  direct,
  seed = 1,
}: Recording) {
  const noise = noiseSource(seed);
  // Low enough that the loudest sample stays inside -1 to 1.
  const level = direct === undefined ? 0.15 : 0.02;
  const background = level * 10 ** (-snr / 20);
  const samples = Float32Array.from(
    { length: Math.round(length * sampleRate) },
    () => noise() * background,
  );
  for (const { at, gain = 1 } of claps) {
    const start = Math.round(at * sampleRate);
    for (let i = start; i < samples.length; i++) {
      const t = (i - start) / sampleRate;
      samples[i] += noise() * level * gain * 10 ** ((-3 * t) / seconds);
    }
    if (direct !== undefined) {
      // A real clap is a burst of a few milliseconds.
      for (let i = start; i < start + 0.003 * sampleRate; i++) {
        samples[i] += noise() * level * gain * 10 ** (direct / 20);
      }
    }
  }
  return samples;
}
