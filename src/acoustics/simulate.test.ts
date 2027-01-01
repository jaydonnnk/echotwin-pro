import { describe, expect, it } from "vitest";
import { SURFACES, type Material, type Room, type Surface } from "@/room";
import { AIR_ABSORPTION, BANDS, MATERIAL_ABSORPTION, type Bands } from "./absorption";
import { simulate, SPEED_OF_SOUND, type Panel } from "./simulate";

const FEET = 0.3048;
const NO_AIR: Bands = [0, 0, 0, 0];
const same = (value: number): Bands => [value, value, value, value];

function box(
  width: number,
  length: number,
  height: number,
  material: Material = "drywall",
): Room {
  const surfaces = Object.fromEntries(
    SURFACES.map((surface) => [surface, material]),
  ) as Room["surfaces"];
  return { width, length, height, surfaces, openings: [] };
}

/** One panel over a whole surface. */
function cover(room: Room, surface: Surface, absorption: Bands): Panel {
  const flat = surface === "floor" || surface === "ceiling";
  const side = surface === "left" || surface === "right";
  return {
    surface,
    left: 0,
    bottom: 0,
    width: side ? room.length : room.width,
    height: flat ? room.length : room.height,
    absorption,
  };
}
const coverAll = (room: Room, absorption: Bands) =>
  SURFACES.map((surface) => cover(room, surface, absorption));

/** The Eyring formula, with its usual term for sound lost to the air. */
function eyring(room: Room, absorption: number, airDbPerKm = 0) {
  const { width, length, height } = room;
  const volume = width * length * height;
  const area = 2 * (width * length + height * (width + length));
  const airPerMeter = airDbPerKm / 1000 / (10 * Math.log10(Math.E));
  return (
    (24 * Math.LN10 * volume) /
    (SPEED_OF_SOUND *
      (-area * Math.log(1 - absorption) + 4 * airPerMeter * volume))
  );
}

const classroom = box(30 * FEET, 30 * FEET, 9 * FEET);
const bathroom = box(1.8, 2.4, 2.4);
const cube = box(6, 6, 6);

describe("evenly covered rooms match Eyring within 10%", () => {
  /*
   * Eyring assumes every path between hits is about equally long. That fails in
   * flat or long rooms with a lot of absorption, where sound lasts longer than
   * the formula says, so those rooms are tested only up to ordinary levels.
   */
  it.each([
    ["classroom", classroom, [0.02, 0.05, 0.1, 0.16]],
    ["hall", box(12, 20, 6), [0.02, 0.05, 0.1, 0.16]],
    ["corridor", box(2, 15, 2.7), [0.02, 0.04, 0.07, 0.1]],
    ["bathroom", bathroom, [0.02, 0.1, 0.3, 0.5]],
    ["cube", cube, [0.02, 0.1, 0.3, 0.5]],
  ] as [string, Room, Bands][])("%s", (_, room, absorption) => {
    const { reverbTimes } = simulate(room, coverAll(room, absorption), {
      air: NO_AIR,
    });
    BANDS.forEach((_, band) => {
      const ratio = reverbTimes[band] / eyring(room, absorption[band]);
      expect(Math.abs(ratio - 1)).toBeLessThan(0.1);
    });
  });

  it("counts the sound lost to the air", () => {
    const hall = box(12, 20, 6, "concrete");
    const { reverbTimes } = simulate(hall);
    BANDS.forEach((_, band) => {
      const expected = eyring(
        hall,
        MATERIAL_ABSORPTION.concrete.values[band],
        AIR_ABSORPTION.values[band],
      );
      expect(Math.abs(reverbTimes[band] / expected - 1)).toBeLessThan(0.1);
    });
  });
});

it("gives the same answer for four bands in one pass as in four passes", () => {
  const layout: [Surface, Material][] = [
    ["front", "drywall"],
    ["right", "glass"],
    ["back", "curtain"],
    ["left", "wood-panel"],
    ["floor", "carpet"],
    ["ceiling", "plaster"],
  ];
  const panels = (pick: (values: Bands) => Bands) =>
    layout.map(([surface, material]) =>
      cover(classroom, surface, pick(MATERIAL_ABSORPTION[material].values)),
    );
  const together = simulate(classroom, panels((values) => values));
  BANDS.forEach((_, band) => {
    const alone = simulate(classroom, panels((values) => same(values[band])));
    const ratio = together.reverbTimes[band] / alone.reverbTimes[band];
    expect(Math.abs(ratio - 1)).toBeLessThan(0.03);
  });
});

it("never gives a longer reverb for more absorption, beyond noise", () => {
  const noise = 1.01;
  for (const surface of SURFACES) {
    for (const seed of [1, 50_000]) {
      let before = simulate(classroom, [], { seed }).reverbTimes;
      for (const width of [1, 2, 4, 6, 8]) {
        const panel = { ...cover(classroom, surface, same(0.9)), width };
        const after = simulate(classroom, [panel], { seed }).reverbTimes;
        BANDS.forEach((_, band) =>
          expect(after[band]).toBeLessThan(before[band] * noise),
        );
        before = after;
      }
    }
  }
}, 30_000);

it("gives the same output for the same input", () => {
  const panels = [cover(classroom, "front", same(0.8))];
  const first = simulate(classroom, panels);
  simulate(bathroom);
  expect(simulate(structuredClone(classroom), structuredClone(panels))).toEqual(
    first,
  );
});

describe("a layout", () => {
  const room = box(6, 8, 3, "concrete");
  const window = {
    kind: "window",
    wall: "left",
    left: 1,
    bottom: 1,
    width: 5,
    height: 1.5,
  } as const;

  it("counts an opening as its own material", () => {
    const withWindow = simulate({ ...room, openings: [window] });
    expect(withWindow.reverbTimes[0]).toBeLessThan(
      simulate(room).reverbTimes[0] * 0.9,
    );
  });

  it("treats an unnamed kind of item as part of the wall", () => {
    const other = { ...window, kind: "other" } as const;
    expect(simulate({ ...room, openings: [other] })).toEqual(simulate(room));
  });

  it("lets a panel cover the opening under it", () => {
    const wall = MATERIAL_ABSORPTION.concrete.values;
    const { left, bottom, width, height } = window;
    const panel = { surface: "left", left, bottom, width, height, absorption: wall } as const;
    const covered = simulate({ ...room, openings: [window] }, [panel]);
    expect(covered.reverbTime).toBeCloseTo(simulate(room).reverbTime, 6);
  });

  it("reports the average of 500, 1000, and 2000 Hz, and clearer speech when treated", () => {
    const bare = simulate(room);
    const [a, b, c] = bare.reverbTimes;
    expect(bare.reverbTime).toBeCloseTo((a + b + c) / 3, 10);

    const treated = simulate(room, [cover(room, "ceiling", same(0.9))]);
    expect(treated.sti).toBeGreaterThan(bare.sti);
  });

  it("handles a room that soaks up everything", () => {
    const { reverbTime, sti } = simulate(room, coverAll(room, same(1.05)));
    expect(reverbTime).toBeLessThan(0.1);
    expect(sti).toBeGreaterThan(0.9);
    expect(sti).toBeLessThanOrEqual(1);
  });
});
