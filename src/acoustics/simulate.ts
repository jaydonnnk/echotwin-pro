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
export const DEFAULT_SEED = 20_270_109;

/** At 20 °C, the same temperature as the air absorption. */
export const SPEED_OF_SOUND = 343;

/**
 * Once every band of a ray is 30 dB down, 1 in 10 is kept and carries the energy
 * of all 10. This leaves the average unchanged, and nearly halves the work in hard
 * rooms. The reverb time is fitted to the first 25 dB, where few rays are thinned.
 */
const FADED = 1e-3;
const KEPT = 0.1;
export const STEP_SECONDS = 0.001;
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

/** Numbers per layer: a rectangle (u0, u1, v0, v1), then what it reflects. */
const LAYER = 8;

const reflected = (absorption: Bands) =>
  absorption.map((a) => 1 - Math.min(1, Math.max(0, a)));

/**
 * What a ray can hit on one surface, top layer first: panels, then openings,
 * then the surface itself. Positions are in the room's own axes: x runs from the
 * left wall to the right, y from the front wall to the back, and z upward.
 */
function layersOn(surface: Surface, room: Room, panels: readonly Panel[]) {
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
  const layers = patches.flatMap(
    ({ left, bottom, width, height, absorption }) => {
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
    },
  );
  const base = MATERIAL_ABSORPTION[room.surfaces[surface]].values;
  return [
    ...layers,
    ...[-Infinity, Infinity, -Infinity, Infinity],
    ...reflected(base),
  ];
}

/** mulberry32: a number from 0 up to 1. Every ray sets `state` before using it. */
let state = 0;
function random() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** MurmurHash3's last step, so that rays next to each other share no pattern. */
function scramble(value: number) {
  let h = value | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** A place in the room's own axes: see `layersOn`. Lengths are in meters. */
export type Point = { x: number; y: number; z: number };

/** One listening place, as a ball that fits inside the room. */
export type Listener = Point & { radius: number };

/** One place to talk from and one to listen at, instead of every place at once. */
type Places = { talker: Point; listener: Listener };

/** A room made ready for tracing, and the energy lost in it so far. */
type Scene = {
  room: Room;
  /** `null` gives the average over every place, which is what `simulate` scores. */
  places: Places | null;
  /** Echoes passing the listener in each step, four bands at a time. */
  heard: Float64Array;
  rays: number;
  scattering: number;
  /** The layers of all six surfaces in one flat array, in `ORDER`. */
  layer: Float64Array;
  /** Where each surface starts in `layer`. */
  firstLayer: Int32Array;
  /** 1 for each surface with more than its own material to hit. */
  hasPatches: Uint8Array;
  /** Energy lost in each step, four bands at a time. */
  losses: Float64Array;
};

const STEPS_PER_METER = 1 / (SPEED_OF_SOUND * STEP_SECONDS);
const MAX_METERS = MAX_SECONDS * SPEED_OF_SOUND;

/**
 * Adds one straight flight to what the listener hears, if it passes through the
 * listener's ball. Sound times the distance flown inside, over the ball's
 * volume, gives the sound passing per square meter, averaged over the ball.
 */
function hear(
  { listener }: Places,
  heard: Float64Array,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  meters: number,
  e0: number,
  e1: number,
  e2: number,
  e3: number,
) {
  const toX = listener.x - x;
  const toY = listener.y - y;
  const toZ = listener.z - z;
  const ahead = toX * dx + toY * dy + toZ * dz;
  if (ahead <= 0) return;
  const { radius } = listener;
  const missed = toX * toX + toY * toY + toZ * toZ - ahead * ahead;
  const squared = radius * radius - missed;
  if (squared <= 0) return;
  const inside = 2 * Math.sqrt(squared);
  const share = inside / ((4 / 3) * Math.PI * radius * radius * radius);
  const step = (((meters + ahead) * STEPS_PER_METER) | 0) * 4;
  if (step >= heard.length) return;
  heard[step] += e0 * share;
  heard[step + 1] += e1 * share;
  heard[step + 2] += e2 * share;
  heard[step + 3] += e3 * share;
}

/**
 * Follows one ray until its energy is spent. This is a function of its own, not
 * a loop inside `trace`, because V8 switches to its fastest code when a
 * function is called. In one long call, some runs took twice as long.
 */
function traceRay(scene: Scene) {
  const { layer, firstLayer, hasPatches, losses, scattering, places } = scene;
  const { width, length, height } = scene.room;

  let x = random() * width;
  let y = random() * length;
  let z = random() * height;
  if (places !== null) ({ x, y, z } = places.talker);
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

  let e0 = 1 / scene.rays;
  let e1 = e0;
  let e2 = e0;
  let e3 = e0;
  const faded = e0 * FADED;
  let meters = 0;
  let fading = true;

  // One turn of this loop for each new random direction.
  while (fading) {
    const speedX = Math.max(Math.abs(dx), 1e-12);
    const speedY = Math.max(Math.abs(dy), 1e-12);
    const speedZ = Math.max(Math.abs(dz), 1e-12);
    // Meters to cross the whole room. A mirror bounce does not change these,
    // so those bounces need no division, which makes them much faster.
    const perX = 1 / speedX;
    const perY = 1 / speedY;
    const perZ = 1 / speedZ;
    const acrossX = width * perX;
    const acrossY = length * perY;
    const acrossZ = height * perZ;
    // The surface ahead on each axis: 1 for the far one, 0 for the near one.
    let farX = dx > 0 ? 1 : 0;
    let farY = dy > 0 ? 1 : 0;
    let farZ = dz > 0 ? 1 : 0;
    // Meters to travel until each of those surfaces is reached.
    let toX = (farX ? width - x : x) * perX;
    let toY = (farY ? length - y : y) * perY;
    let toZ = (farZ ? height - z : z) * perZ;

    let surface: number;
    do {
      // The first flight is the voice itself, not an echo, so it is left out.
      if (places !== null && meters > 0) {
        hear(
          places,
          scene.heard,
          farX ? width - toX * speedX : toX * speedX,
          farY ? length - toY * speedY : toY * speedY,
          farZ ? height - toZ * speedZ : toZ * speedZ,
          farX ? speedX : -speedX,
          farY ? speedY : -speedY,
          farZ ? speedZ : -speedZ,
          meters,
          e0,
          e1,
          e2,
          e3,
        );
      }
      if (toX < toY && toX < toZ) {
        surface = farX;
        meters += toX;
        toY -= toX;
        toZ -= toX;
        toX = acrossX;
        farX ^= 1;
      } else if (toY < toZ) {
        surface = 2 + farY;
        meters += toY;
        toX -= toY;
        toZ -= toY;
        toY = acrossY;
        farY ^= 1;
      } else {
        surface = 4 + farZ;
        meters += toZ;
        toX -= toZ;
        toY -= toZ;
        toZ = acrossZ;
        farZ ^= 1;
      }
      if (meters >= MAX_METERS) {
        fading = false;
        break;
      }

      let at = firstLayer[surface];
      if (hasPatches[surface]) {
        const atX = farX ? width - toX * speedX : toX * speedX;
        const atY = farY ? length - toY * speedY : toY * speedY;
        const atZ = farZ ? height - toZ * speedZ : toZ * speedZ;
        const u = surface < 2 ? atY : atX;
        const v = surface < 4 ? atZ : atY;
        // The last layer is the surface itself, and it always matches.
        while (
          u < layer[at] ||
          u > layer[at + 1] ||
          v < layer[at + 2] ||
          v > layer[at + 3]
        ) {
          at += LAYER;
        }
      }

      const step = ((meters * STEPS_PER_METER) | 0) * 4;
      const left0 = e0 * layer[at + 4];
      const left1 = e1 * layer[at + 5];
      const left2 = e2 * layer[at + 6];
      const left3 = e3 * layer[at + 7];
      losses[step] += e0 - left0;
      losses[step + 1] += e1 - left1;
      losses[step + 2] += e2 - left2;
      losses[step + 3] += e3 - left3;
      e0 = left0;
      e1 = left1;
      e2 = left2;
      e3 = left3;
      if (e0 < faded && e1 < faded && e2 < faded && e3 < faded) {
        fading = random() < KEPT;
        e0 /= KEPT;
        e1 /= KEPT;
        e2 /= KEPT;
        e3 /= KEPT;
      }
    } while (fading && random() >= scattering);
    if (!fading) break;

    x = farX ? width - toX * speedX : toX * speedX;
    y = farY ? length - toY * speedY : toY * speedY;
    z = farZ ? height - toZ * speedZ : toZ * speedZ;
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
    dx = surface < 2 ? out : a;
    dy = surface < 2 ? a : surface < 4 ? out : b;
    dz = surface < 4 ? b : out;
  }
}

/**
 * Follows rays around the room and records how much energy each band loses at
 * each moment. Rays start anywhere, in any direction, so the result is the
 * average over every place a talker and a listener could be. With `places`,
 * they all start at the talker, and the echoes at the listener are kept too.
 *
 * Every ray has its own random numbers, which do not depend on the materials.
 * Two layouts are therefore compared with the same rays, which cancels much of
 * the noise. Only arithmetic and square roots are used, because sine and cosine
 * can differ slightly between browsers.
 */
function trace(
  room: Room,
  panels: readonly Panel[],
  rays: number,
  seed: number,
  scattering: number,
  places: Places | null,
) {
  const layers = ORDER.map((surface) => layersOn(surface, room, panels));
  const firstLayer = new Int32Array(6);
  for (let i = 1; i < 6; i++) {
    firstLayer[i] = firstLayer[i - 1] + layers[i - 1].length;
  }
  const scene: Scene = {
    room,
    places,
    heard: new Float64Array(places ? (MAX_SECONDS / STEP_SECONDS) * 4 : 0),
    rays,
    scattering,
    layer: Float64Array.from(layers.flat()),
    firstLayer,
    hasPatches: Uint8Array.from(layers, (list) => (list.length > LAYER ? 1 : 0)),
    losses: new Float64Array((MAX_SECONDS / STEP_SECONDS) * 4),
  };
  for (let ray = 0; ray < rays; ray++) {
    state = scramble(seed + ray);
    traceRay(scene);
  }
  return scene;
}

/**
 * What one listener hears after one talker makes a click: the echoes only, with
 * no loss to the air yet. Each value is the energy arriving in one step, where 1
 * is the click itself heard 1 m from the talker. Bands are four at a time.
 */
export function traceEchoes(
  room: Room,
  panels: readonly Panel[],
  talker: Point,
  listener: Listener,
  rays: number,
) {
  const places = { talker, listener };
  const { heard } = trace(
    room,
    panels,
    rays,
    DEFAULT_SEED,
    DEFAULT_SCATTERING,
    places,
  );
  // At 1 m, a click has spread over a ball of 4 pi square meters.
  return heard.map((energy) => energy * 4 * Math.PI);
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
  const { losses } = trace(room, panels, rays, seed, scattering, null);
  const decays = air.map((db, band) => decayOf(losses, band, db));
  const [a, b, c, d] = decays.map(reverbTime);
  return {
    reverbTimes: [a, b, c, d],
    reverbTime: (a + b + c) / 3,
    sti: speechIndex(decays),
  };
}
