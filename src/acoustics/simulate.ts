import type { Room, Surface } from "@/room";
import {
  AIR_ABSORPTION,
  MATERIAL_ABSORPTION,
  OPENING_ABSORPTION,
  type Bands,
} from "./absorption";
import { reverbTime, speechIndex, type Decay } from "./decay";

/**
 * A treatment panel lying flat on one surface. Lengths are in meters.
 *
 * On a wall, `left` is measured from the wall's left corner as seen from inside,
 * and `bottom` from the floor, the same as an `Opening`.
 * The floor and ceiling both use a floor plan drawn with the front wall at the
 * top: `left` is measured from the left wall, and `bottom` from the back wall.
 *
 * A panel covers any opening under it, and the first panel listed covers later
 * ones. Checking that a layout is allowed is not the simulator's job.
 */
export type Panel = {
  surface: Surface;
  left: number;
  bottom: number;
  width: number;
  height: number;
  /** Lab values can be above 1. They count as 1 here. */
  absorption: Bands;
};

export type SimResult = {
  /** Seconds for the sound to fade by 60 dB, in the order of `BANDS`. */
  reverbTimes: Bands;
  /** The headline number: the average of 500, 1000, and 2000 Hz, in seconds. */
  reverbTime: number;
  /** Speech transmission index, 0 to 1, as if there were no background noise. */
  sti: number;
};

export type SimOptions = {
  rays?: number;
  seed?: number;
  /** Share of reflections that leave in a random direction, not like a mirror. */
  scattering?: number;
  /** Sound lost to the air, in dB per km by band. */
  air?: Bands;
};

/**
 * 30% stands for ordinary furniture and uneven walls, and matches the evidence
 * in section 4 of the build plan. It is an assumption, not a measured value.
 */
export const DEFAULT_SCATTERING = 0.3;
export const DEFAULT_RAYS = 10_000;
const DEFAULT_SEED = 20_270_109;

/** At 20 °C, the same temperature as the air absorption. */
export const SPEED_OF_SOUND = 343;

/** A ray stops once every band is 60 dB down. */
const FADED = 1e-6;
const STEP_SECONDS = 0.001;
/** Only a stop for a room that hardly fades at all. */
const MAX_SECONDS = 60;

/** Surfaces by index: two for each axis, the one at 0 first. */
const ORDER: readonly Surface[] = [
  "left",
  "right",
  "front",
  "back",
  "floor",
  "ceiling",
];

/** Numbers per patch: a rectangle (u0, u1, v0, v1), then what it reflects. */
const PATCH = 8;

const reflected = (absorption: Bands) =>
  Float64Array.from(absorption, (a) => 1 - Math.min(1, Math.max(0, a)));

/**
 * The patches on one surface, in the room's own axes: x runs from the left wall
 * to the right, y from the front wall to the back, and z up from the floor.
 */
function patchesOn(surface: Surface, room: Room, panels: readonly Panel[]) {
  const openings = room.openings.flatMap((opening) => {
    const absorption = OPENING_ABSORPTION[opening.kind]?.values;
    return opening.wall === surface && absorption
      ? [{ ...opening, absorption }]
      : [];
  });
  const patches = [
    ...panels.filter((panel) => panel.surface === surface),
    ...openings,
  ];
  return Float64Array.from(
    patches.flatMap(({ left, bottom, width, height, absorption }) => {
      const up = [bottom, bottom + height];
      const along = [left, left + width];
      const mirrored = (size: number, [from, to]: number[]) => [
        size - to,
        size - from,
      ];
      const rectangle = {
        front: [...along, ...up],
        right: [...along, ...up],
        back: [...mirrored(room.width, along), ...up],
        left: [...mirrored(room.length, along), ...up],
        floor: [...along, ...mirrored(room.length, up)],
        ceiling: [...along, ...mirrored(room.length, up)],
      }[surface];
      return [...rectangle, ...reflected(absorption)];
    }),
  );
}

/**
 * Follows rays around the room and records how much energy each band loses at
 * each moment. Rays start anywhere, in any direction, so the result is the
 * average over every place a talker and a listener could be.
 *
 * Every ray has its own random numbers, which do not depend on the materials.
 * Two layouts are therefore compared with the same rays, which cancels most of
 * the noise. Only arithmetic and square roots are used, because sine and cosine
 * can differ slightly between browsers.
 */
function traceLosses(
  room: Room,
  panels: readonly Panel[],
  rays: number,
  seed: number,
  scattering: number,
) {
  const { width, length, height } = room;
  const bases = ORDER.map((surface) =>
    reflected(MATERIAL_ABSORPTION[room.surfaces[surface]].values),
  );
  const patches = ORDER.map((surface) => patchesOn(surface, room, panels));
  const losses = new Float64Array((MAX_SECONDS / STEP_SECONDS) * 4);
  const stepsPerMeter = 1 / (SPEED_OF_SOUND * STEP_SECONDS);
  const maxMeters = MAX_SECONDS * SPEED_OF_SOUND;

  let state = 0;
  /** mulberry32: a number from 0 up to 1. */
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let ray = 0; ray < rays; ray++) {
    state = Math.imul(seed + ray, 0x9e3779b1);

    let x = random() * width;
    let y = random() * length;
    let z = random() * height;
    // A random point in a ball gives a direction that favors none.
    let dx: number;
    let dy: number;
    let dz: number;
    let squared: number;
    do {
      dx = random() * 2 - 1;
      dy = random() * 2 - 1;
      dz = random() * 2 - 1;
      squared = dx * dx + dy * dy + dz * dz;
    } while (squared > 1 || squared < 1e-6);
    const scale = 1 / Math.sqrt(squared);
    dx *= scale;
    dy *= scale;
    dz *= scale;

    let e0 = 1 / rays;
    let e1 = e0;
    let e2 = e0;
    let e3 = e0;
    const faded = e0 * FADED;
    let meters = 0;

    while (e0 > faded || e1 > faded || e2 > faded || e3 > faded) {
      // The nearest of the three surfaces ahead. Dividing by 0 gives Infinity.
      const toX = (dx > 0 ? width - x : x) / Math.abs(dx);
      const toY = (dy > 0 ? length - y : y) / Math.abs(dy);
      const toZ = (dz > 0 ? height - z : z) / Math.abs(dz);
      const distance = Math.min(toX, toY, toZ);
      meters += distance;
      if (meters >= maxMeters) break;
      x += dx * distance;
      y += dy * distance;
      z += dz * distance;

      // Which surface, and where on it.
      let surface: number;
      let u: number;
      let v: number;
      if (distance === toX) {
        surface = dx > 0 ? 1 : 0;
        x = dx > 0 ? width : 0;
        u = y;
        v = z;
      } else if (distance === toY) {
        surface = dy > 0 ? 3 : 2;
        y = dy > 0 ? length : 0;
        u = x;
        v = z;
      } else {
        surface = dz > 0 ? 5 : 4;
        z = dz > 0 ? height : 0;
        u = x;
        v = y;
      }

      let reflects = bases[surface];
      let from = 0;
      const list = patches[surface];
      for (let p = 0; p < list.length; p += PATCH) {
        if (
          u >= list[p] &&
          u <= list[p + 1] &&
          v >= list[p + 2] &&
          v <= list[p + 3]
        ) {
          reflects = list;
          from = p + 4;
          break;
        }
      }

      const step = Math.floor(meters * stepsPerMeter) * 4;
      const r0 = reflects[from];
      const r1 = reflects[from + 1];
      const r2 = reflects[from + 2];
      const r3 = reflects[from + 3];
      losses[step] += e0 * (1 - r0);
      losses[step + 1] += e1 * (1 - r1);
      losses[step + 2] += e2 * (1 - r2);
      losses[step + 3] += e3 * (1 - r3);
      e0 *= r0;
      e1 *= r1;
      e2 *= r2;
      e3 *= r3;

      if (random() < scattering) {
        // A random point in a disk, lifted onto the half-ball above it, gives
        // Lambert's law: most sound leaves close to straight out.
        let a: number;
        let b: number;
        do {
          a = random() * 2 - 1;
          b = random() * 2 - 1;
          squared = a * a + b * b;
        } while (squared > 1);
        const out = Math.sqrt(1 - squared) * (surface % 2 === 0 ? 1 : -1);
        if (surface < 2) {
          dx = out;
          dy = a;
          dz = b;
        } else if (surface < 4) {
          dx = a;
          dy = out;
          dz = b;
        } else {
          dx = a;
          dy = b;
          dz = out;
        }
      } else if (surface < 2) {
        dx = -dx;
      } else if (surface < 4) {
        dy = -dy;
      } else {
        dz = -dz;
      }
    }
  }
  return losses;
}

/** Energy left at each step, from what is lost later, with the air's share. */
function decayOf(losses: Float64Array, band: number, airDbPerKm: number): Decay {
  const energy = new Float64Array(losses.length / 4 + 1);
  for (let i = energy.length - 2; i >= 0; i--) {
    energy[i] = energy[i + 1] + losses[i * 4 + band];
  }
  // All sound travels at one speed, so the air can be applied afterwards.
  const dbPerStep = (airDbPerKm / 1000) * SPEED_OF_SOUND * STEP_SECONDS;
  for (let i = 0; i < energy.length && energy[i] > 0; i++) {
    energy[i] *= 10 ** ((-dbPerStep * i) / 10);
  }
  return { stepSeconds: STEP_SECONDS, energy };
}

/** Scores a room, with any treatment panels. The same input gives the same score. */
export function simulate(
  room: Room,
  panels: readonly Panel[] = [],
  {
    rays = DEFAULT_RAYS,
    seed = DEFAULT_SEED,
    scattering = DEFAULT_SCATTERING,
    air = AIR_ABSORPTION.values,
  }: SimOptions = {},
): SimResult {
  const losses = traceLosses(room, panels, rays, seed, scattering);
  const decays = air.map((db, band) => decayOf(losses, band, db));
  const [a, b, c, d] = decays.map(reverbTime);
  return {
    reverbTimes: [a, b, c, d],
    reverbTime: (a + b + c) / 3,
    sti: speechIndex(decays),
  };
}
