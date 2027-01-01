import { expect, it } from "vitest";
import { reverbTime, speechIndex, type Decay } from "./decay";

/** A perfectly even fade that takes `seconds` to drop by 60 dB. */
function evenFade(seconds: number): Decay {
  const stepSeconds = 0.001;
  const energy = Float64Array.from(
    { length: 3 * seconds * 1000 },
    (_, i) => 10 ** ((-6 * i * stepSeconds) / seconds),
  );
  return { stepSeconds, energy };
}

it.each([0.3, 1.2, 5])("reads an even %s s fade as that long", (seconds) => {
  expect(reverbTime(evenFade(seconds))).toBeCloseTo(seconds, 3);
});

it.each([0.3, 0.6, 1.2, 3])("matches the STI formula for an even %s s fade", (seconds) => {
  // With all bands equal, the band weights cancel out. Houtgast and Steeneken's
  // formula gives how much of each modulation survives.
  const frequencies = [0.63, 0.8, 1, 1.25, 1.6, 2, 2.5, 3.15, 4, 5, 6.3, 8, 10, 12.5];
  const indexes = frequencies.map((hz) => {
    const m = 1 / Math.hypot(1, (2 * Math.PI * hz * seconds) / (6 * Math.LN10));
    const snr = 10 * Math.log10(m / (1 - m));
    return (Math.min(15, Math.max(-15, snr)) + 15) / 30;
  });
  const expected = indexes.reduce((sum, ti) => sum + ti, 0) / indexes.length;

  const fade = evenFade(seconds);
  expect(speechIndex([fade, fade, fade, fade])).toBeCloseTo(expected, 3);
});
