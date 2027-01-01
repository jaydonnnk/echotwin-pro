import { describe, expect, it } from "vitest";
import { BLANK_ROOM } from "@/components/room-form";
import { exampleTreatment, EXAMPLE_ABSORPTION } from "@/components/ListenButton.example";
import { SURFACES, type Material, type Room } from "@/room";
import { BANDS } from "./absorption";
import { reverbTime } from "./decay";
import { impulseResponse, listeningPlaces, SAMPLE_RATE } from "./impulse";
import { complex, fft, inverseFft, sizeFor } from "./impulse-fft";
import { PEAK, soundsIn } from "./impulse-voice";
import { simulate, SPEED_OF_SOUND, type Panel } from "./simulate";

const box = (
  width: number,
  length: number,
  height: number,
  material: Material,
): Room => ({
  width,
  length,
  height,
  surfaces: Object.fromEntries(
    SURFACES.map((surface) => [surface, material]),
  ) as Room["surfaces"],
  openings: [],
});

/** One octave of a signal, cut out with hard edges. It shares no code with the noise. */
function octave(signal: Float32Array, hz: number) {
  const size = sizeFor(signal.length * 2);
  const spectrum = complex(size);
  spectrum.re.set(signal);
  fft(spectrum);
  for (let i = 0; i < size; i++) {
    const at = (Math.min(i, size - i) * SAMPLE_RATE) / size;
    if (at < hz / Math.SQRT2 || at >= hz * Math.SQRT2) {
      spectrum.re[i] = 0;
      spectrum.im[i] = 0;
    }
  }
  inverseFft(spectrum);
  return spectrum.re.subarray(0, signal.length);
}

/** The reverb time of a waveform, measured the way a recording would be. */
function measure(response: Float32Array) {
  return BANDS.map((hz) => {
    const energy = new Float64Array(Math.ceil((response.length / SAMPLE_RATE) * 1000) + 1);
    octave(response, hz).forEach((value, i) => {
      energy[Math.floor((i / SAMPLE_RATE) * 1000)] += value * value;
    });
    return reverbTime({ stepSeconds: 0.001, energy });
  });
}

function directSample(room: Room) {
  const { talker, listener } = listeningPlaces(room);
  const meters = Math.hypot(
    talker.x - listener.x,
    talker.y - listener.y,
    talker.z - listener.z,
  );
  return { meters, sample: Math.round((meters / SPEED_OF_SOUND) * SAMPLE_RATE) };
}

/** Energy from 50 ms after the voice itself, where it starts to blur speech. */
function lateEnergy(room: Room, response: Float32Array) {
  const from = directSample(room).sample + 0.05 * SAMPLE_RATE;
  return response.subarray(from).reduce((sum, value) => sum + value * value, 0);
}
const inDb = (ratio: number) => 10 * Math.log10(ratio);

const classroom = BLANK_ROOM;
const blockRoom = box(7, 10, 3, "painted-brick");
const officeRoom: Room = {
  ...classroom,
  surfaces: { ...classroom.surfaces, floor: "carpet", ceiling: "acoustic-tile" },
};
const cases: [string, Room, readonly Panel[]][] = [
  ["bare classroom", classroom, []],
  ["treated classroom", classroom, exampleTreatment(classroom).panels],
  ["bare block room", blockRoom, []],
  ["treated block room", blockRoom, exampleTreatment(blockRoom).panels],
  ["carpet and ceiling tile", officeRoom, []],
];

it.each(cases)("%s: every band fades as fast as simulate says", (_, room, panels) => {
  const { reverbTimes } = simulate(room, panels, { rays: 40_000 });
  const measured = measure(impulseResponse(room, panels));
  BANDS.forEach((_, band) => {
    expect(Math.abs(measured[band] / reverbTimes[band] - 1)).toBeLessThan(0.07);
  });
});

it("has the voice first, as loud as its distance allows, then the echoes", () => {
  const response = impulseResponse(classroom);
  const { meters, sample } = directSample(classroom);
  expect(response.subarray(0, sample).every((value) => value === 0)).toBe(true);
  expect(response[sample]).toBeCloseTo(1 / meters, 6);
  expect(response[sample + 1]).not.toBe(0);
});

it("matches the textbook loudness of echoes in a hard, even room", () => {
  // Echoes add up to 4 x 4 pi / room constant, if 1 is the voice at 1 m.
  const room = box(6, 6, 6, "brick");
  const response = impulseResponse(room);
  const { sample } = directSample(room);
  const noAir = 0.04;
  const constant = (6 * 36 * noAir) / (1 - noAir);
  const band = octave(response.slice(sample + 1), 1000);
  // One octave at 1000 Hz covers this share of all frequencies.
  const share = (1000 * (Math.SQRT2 - Math.SQRT1_2)) / (SAMPLE_RATE / 2);
  const energy = band.reduce((sum, value) => sum + value * value, 0) / share;
  expect(Math.abs(inDb(energy / ((16 * Math.PI) / constant)))).toBeLessThan(1);
});

it("gives the same response every time", () => {
  const room = box(3, 4, 2.5, "drywall");
  expect(impulseResponse(structuredClone(room))).toEqual(impulseResponse(room));
});

it.each([
  ["smallest", box(1, 1, 1.8, "drywall")],
  ["low and wide", box(40, 40, 1.8, "carpet")],
  ["fully soft", box(4, 5, 3, "curtain")],
])("handles the %s room", (_, room) => {
  const response = impulseResponse(room, exampleTreatment(room).panels);
  expect(response.every(Number.isFinite)).toBe(true);
  expect(response.some((value) => value !== 0)).toBe(true);
});

describe("a voice in both rooms", () => {
  // Short bursts with gaps, like words.
  const voice = Float32Array.from({ length: 2 * SAMPLE_RATE }, (_, i) =>
    i % (SAMPLE_RATE / 2) < SAMPLE_RATE / 5 ? Math.sin(i * 0.13) * 0.5 : 0,
  );
  const bare = impulseResponse(classroom);
  const treated = impulseResponse(classroom, exampleTreatment(classroom).panels);
  const sounds = soundsIn(voice, bare, treated)!;

  it("uses one volume, and neither sound clips", () => {
    const peak = (sound: Float32Array) =>
      sound.reduce((max, value) => Math.max(max, Math.abs(value * sounds.gain)), 0);
    expect(Math.max(peak(sounds.bare), peak(sounds.treated))).toBeCloseTo(PEAK, 5);
    expect(sounds.treated).toHaveLength(sounds.bare.length);
  });

  it("keeps the real difference in loudness", () => {
    // The voice reaches both listeners directly before any echo does.
    const { sample } = directSample(classroom);
    expect(sounds.bare[sample + 5]).toBeCloseTo(voice[5] * bare[sample], 1);
    expect(inDb(lateEnergy(classroom, bare) / lateEnergy(classroom, treated))).toBeGreaterThan(6);
  });

  it("adds echoes the same way as doing it one sample at a time", () => {
    const short = voice.subarray(0, 300);
    const result = soundsIn(short, bare, treated)!;
    for (const at of [1000, 5000, 20_000]) {
      const expected = short.reduce((sum, value, i) => sum + value * (bare[at - i] ?? 0), 0);
      expect(result.bare[at]).toBeCloseTo(expected, 6);
    }
  });

  it("gives no sound for a silent clip", () => {
    expect(soundsIn(new Float32Array(1000), bare, treated)).toBeNull();
  });
});

it("has a source for the example's absorption", () => {
  expect(EXAMPLE_ABSORPTION.source).toMatch(/^https:\/\//);
  expect(EXAMPLE_ABSORPTION.row).not.toBe("");
});
