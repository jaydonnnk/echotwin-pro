import {
  BANDS,
  MATERIAL_ABSORPTION,
  OPENING_ABSORPTION,
  type Bands,
} from "@/acoustics/absorption";
import { simulate, type Panel, type SimOptions } from "@/acoustics/simulate";
import { SURFACES, type Room, type Surface } from "@/room";
import { BLANKET_ABSORPTION } from "./blankets";
import type { TestPlan } from "./test-plan";

/** One number for each of `BANDS`, or null where there is no clean reading. */
export type Readings = [
  number | null,
  number | null,
  number | null,
  number | null,
];

/** More rays than the app uses, because soft rooms are noisy at 10,000. */
export const PREDICTION_RAYS = 40_000;

/**
 * The most that matching may add to, or take from, the absorption of each bare
 * surface. Published values for hard surfaces differ by a few hundredths from one
 * table to the next, so 0.05 covers that and small leaks, and no more. A bigger gap
 * means that the size, a material, or the recording is wrong.
 */
export const MAX_ADJUSTMENT = 0.05;

/** How closely the matched model must repeat the measured bare room. */
const MATCH_TOLERANCE = 0.01;
/** Matching stops here. It is well below the noise of any clap recording. */
const MATCH_TARGET = 0.002;
const MAX_TURNS = 12;

/** Share scattered by an empty room with flat walls: an assumption, see below. */
const FLAT_WALL_SCATTERING = 0.1;

const map4 = <T, U>(
  values: readonly [T, T, T, T],
  change: (value: T, band: number) => U,
) => values.map(change) as [U, U, U, U];

/** Never below half the published value, so no surface becomes a perfect mirror. */
const adjusted = (published: Bands, adjustment: Bands) =>
  map4(published, (a, band) =>
    Math.min(1, Math.max(a / 2, a + adjustment[band])),
  );

function wholeSurface(room: Room, surface: Surface, absorption: Bands): Panel {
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

/**
 * The bare room with the adjustment, as panels laid over every opening and every
 * surface. This leaves the simulator itself untouched. Openings come first,
 * because the first panel listed covers later ones.
 */
function adjustedRoom(room: Room, adjustment: Bands): Panel[] {
  const openings = room.openings.flatMap(({ kind, wall, ...position }) => {
    const published = OPENING_ABSORPTION[kind]?.values;
    const { left, bottom, width, height } = position;
    return published
      ? [
          {
            surface: wall,
            left,
            bottom,
            width,
            height,
            absorption: adjusted(published, adjustment),
          },
        ]
      : [];
  });
  const surfaces = SURFACES.map((surface) =>
    wholeSurface(
      room,
      surface,
      adjusted(MATERIAL_ABSORPTION[room.surfaces[surface]].values, adjustment),
    ),
  );
  return [...openings, ...surfaces];
}

export class MatchError extends Error {}

/**
 * Finds the absorption to add to every bare surface so that the model repeats the
 * measured bare room, one number for each band. More absorption always means a
 * shorter time, so halving the gap again and again finds it.
 */
function matchBareRoom(room: Room, measured: Readings, options: SimOptions) {
  const timesAt = (adjustment: Bands, rays = options.rays ?? PREDICTION_RAYS) =>
    simulate(room, adjustedRoom(room, adjustment), { ...options, rays })
      .reverbTimes;
  // The two ends only bracket the answer, so a quarter of the rays will do.
  const fewer = Math.ceil((options.rays ?? PREDICTION_RAYS) / 4);
  const longest = timesAt(map4(BANDS, () => -MAX_ADJUSTMENT), fewer);
  const shortest = timesAt(map4(BANDS, () => MAX_ADJUSTMENT), fewer);
  const misses = BANDS.flatMap((hz, band) => {
    const time = measured[band];
    if (time === null) return [];
    const high = longest[band] * (1 + MATCH_TOLERANCE);
    const low = shortest[band] * (1 - MATCH_TOLERANCE);
    if (time >= low && time <= high) return [];
    return [
      `${hz} Hz: measured ${time.toFixed(2)} s, but the model can only reach ${shortest[band].toFixed(2)} to ${longest[band].toFixed(2)} s`,
    ];
  });
  if (misses.length > 0) {
    throw new MatchError(
      [
        "The room description does not explain the measured bare room:",
        ...misses.map((miss) => `  ${miss}`),
        "Check the size, the materials, missing doors or open doorways, and the recordings.",
      ].join("\n"),
    );
  }

  // One over the time grows almost evenly with absorption, so a straight line
  // between the two ends lands close, and a few turns are enough.
  let low = { at: map4(BANDS, () => -MAX_ADJUSTMENT), times: longest };
  let high = { at: map4(BANDS, () => MAX_ADJUSTMENT), times: shortest };
  let guess = low.at;
  let times = longest;
  const gap = () =>
    Math.max(
      ...measured.map((time, band) =>
        time === null ? 0 : Math.abs(times[band] / time - 1),
      ),
    );
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (turn > 0 && gap() <= MATCH_TARGET) break;
    guess = map4(measured, (time, band) => {
      if (time === null) return 0;
      const from = 1 / low.times[band];
      const to = 1 / high.times[band];
      const share = Math.min(1, Math.max(0, (1 / time - from) / (to - from)));
      return low.at[band] + share * (high.at[band] - low.at[band]);
    });
    times = timesAt(guess);
    const tooLong = map4(measured, (time, band) => times[band] > (time ?? 0));
    const pick = (ifLong: Bands, otherwise: Bands) =>
      map4(ifLong, (value, band) => (tooLong[band] ? value : otherwise[band]));
    low = { at: pick(guess, low.at), times: pick(times, low.times) };
    high = {
      at: map4(guess, (x, band) => (tooLong[band] ? high.at[band] : x)),
      times: map4(times, (t, band) => (tooLong[band] ? high.times[band] : t)),
    };
  }
  if (gap() > MATCH_TOLERANCE) {
    throw new MatchError("The model did not settle on the measured bare room.");
  }
  // A band with no reading has nothing to match, so its guess stays at 0.
  return { adjustment: guess, matched: times };
}

/**
 * Which bands count. 1000 and 2000 Hz always do, and a room without a clean
 * reading of both cannot be tested. 500 Hz is left out of bathrooms, as the build
 * plan says, and of any room so small that single resonances, not a smooth decay,
 * rule the band. That happens below the Schroeder frequency, 2000 * sqrt(T / V):
 * https://en.wikipedia.org/wiki/Room_acoustics
 */
export function chooseBands(
  { room, bathroom }: Pick<TestPlan, "room" | "bathroom">,
  bare: Readings,
) {
  if (bare[1] === null || bare[2] === null) {
    throw new MatchError(
      "There is no clean bare-room reading at both 1000 and 2000 Hz. Record the bare claps again, louder or in a quieter moment.",
    );
  }
  const without500 = (reason: string) => ({ bands: [1, 2], reason });
  if (bathroom) return without500("500 Hz is left out of every bathroom test.");
  if (bare[0] === null) {
    return without500("500 Hz had no clean reading in the bare room.");
  }
  const volume = room.width * room.length * room.height;
  const schroeder = 2000 * Math.sqrt(bare[0] / volume);
  return BANDS[0] / Math.SQRT2 < schroeder
    ? without500(
        `500 Hz is left out because the room is small: single resonances rule below about ${Math.round(schroeder)} Hz.`,
      )
    : { bands: [0, 1, 2], reason: "500, 1000, and 2000 Hz all count." };
}

/** The headline number: the average over the bands that count. */
export function average(readings: readonly (number | null)[], bands: number[]) {
  const times = bands.map((band) => readings[band]);
  return times.every((time) => time !== null)
    ? times.reduce((sum, time) => sum + time, 0) / times.length
    : null;
}

/** Shortest, middle, and longest time, in seconds. */
export type Range = { shortest: number; middle: number; longest: number };

const rangeOf = (shortest: number, longest: number): Range => ({
  shortest,
  middle: (shortest + longest) / 2,
  longest,
});

/** The bare room matched to its recording, and the blankets added to it. */
function predictTimes(
  { room, blankets }: TestPlan,
  bare: Readings,
  options: SimOptions,
) {
  const { adjustment, matched } = matchBareRoom(room, bare, options);
  const base = adjustedRoom(room, adjustment);
  const treated = (level: "low" | "high") =>
    simulate(
      room,
      [
        ...blankets.map(({ kind, wall, left, bottom, width, height }) => ({
          surface: wall,
          left,
          bottom,
          width,
          height,
          absorption: BLANKET_ABSORPTION[kind][level].values,
        })),
        ...base,
      ],
      options,
    ).reverbTimes;
  return {
    adjustment,
    matched,
    longest: treated("low"),
    shortest: treated("high"),
  };
}

/** Predicts the treated room from the plan and the measured bare room. */
export function predict(
  plan: TestPlan,
  bare: Readings,
  options: SimOptions = { rays: PREDICTION_RAYS },
) {
  const { bands, reason } = chooseBands(plan, bare);
  const headline = (times: { shortest: Bands; longest: Bands }) =>
    rangeOf(average(times.shortest, bands)!, average(times.longest, bands)!);

  const times = predictTimes(plan, bare, options);
  const unmatched = simulate(plan.room, [], options).reverbTimes;
  const treated = headline(times);
  const bareTime = average(bare, bands)!;
  return {
    bands: BANDS.map((hz, band) => {
      const measured = bare[band] !== null;
      return {
        hz,
        counts: bands.includes(band),
        bareMeasured: bare[band],
        bareModelBeforeMatching: unmatched[band],
        bareModelAfterMatching: measured ? times.matched[band] : null,
        absorptionAdded: measured ? times.adjustment[band] : null,
        treated: measured
          ? rangeOf(times.shortest[band], times.longest[band])
          : null,
      };
    }),
    bandsNote: reason,
    bare: bareTime,
    treated,
    /**
     * False if "nothing changed" would also land inside the pass mark. A pass
     * would then prove little, so more blankets are needed.
     */
    convincing: bareTime > treated.middle * (1 + PASS_MARGIN),
    /**
     * Not part of the pass mark. The app assumes that 30% of reflections scatter,
     * which stands for a furnished room. An empty room scatters less, and then
     * sound between two bare walls lasts longer. Saved beforehand, so that it
     * cannot be an excuse made up after a miss.
     */
    ifWallsScatterLess: {
      scattering: FLAT_WALL_SCATTERING,
      treated: headline(
        predictTimes(plan, bare, {
          ...options,
          scattering: FLAT_WALL_SCATTERING,
        }),
      ),
    },
  };
}

export type Prediction = ReturnType<typeof predict>;

/** The plan's pass mark: within 20% of the middle of the predicted range. */
export const PASS_MARGIN = 0.2;
