import * as z from "zod";
import {
  SURFACE_LABELS,
  WALLS,
  openingName,
  roomSchema,
  wallWidth,
  type Room,
} from "@/room";
import type { BlanketKind } from "./blankets";

/**
 * `room.json`: what the tester writes down before the test. Lengths are in the
 * unit the file names, and `readTestPlan` turns them into meters.
 */

const FEET = 0.3048;
/** The same slack as `roomSchema`, for sizes read off a tape measure. */
const FIT_TOLERANCE = 0.05;

const length = z.number().positive();
const offset = z.number().min(0);

const blanketSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(["blanket", "duvet"] satisfies BlanketKind[]),
  wall: z.enum(WALLS),
  /** From the wall's left corner, seen from inside, the same as an opening. */
  left: offset,
  /** From the floor to the lower edge. */
  bottom: offset,
  /** The size as hung. Folds and doubled cloth do not count twice. */
  width: length,
  height: length,
});

export type Blanket = z.infer<typeof blanketSchema>;

const fileSchema = z.object({
  name: z.string().min(1),
  /** True only for invented data. Every file made from it then says so. */
  madeUp: z.boolean(),
  units: z.enum(["m", "ft"]),
  bathroom: z.boolean(),
  notes: z.string().optional(),
  room: z.looseObject({}),
  blankets: z.array(blanketSchema).min(1),
});

/** A checked test, with every length in meters. */
export type TestPlan = {
  name: string;
  madeUp: boolean;
  bathroom: boolean;
  notes?: string;
  room: Room;
  blankets: Blanket[];
};

export class PlanError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

const LENGTH_KEYS = new Set(["width", "length", "height", "left", "bottom"]);

/** Multiplies every length in a JSON value, and leaves the rest alone. */
function scaled<T>(value: T, factor: number): T {
  const visit = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(visit);
    if (item === null || typeof item !== "object") return item;
    return Object.fromEntries(
      Object.entries(item).map(([key, inner]) => [
        key,
        LENGTH_KEYS.has(key) && typeof inner === "number"
          ? inner * factor
          : visit(inner),
      ]),
    );
  };
  return visit(value) as T;
}

/** Turns Zod's issues into lines to read, with blanks named as blanks. */
const describe = (json: unknown, issues: z.core.$ZodIssue[], prefix = "") =>
  issues.map(({ path, message }) => {
    const value = path.reduce<unknown>(
      (inner, key) => (inner as Record<PropertyKey, unknown> | null)?.[key],
      json,
    );
    const blank = value === null || value === undefined;
    return `${prefix}${path.join(".")}: ${blank ? "Not filled in." : message}`;
  });

type Patch = Pick<Blanket, "wall" | "left" | "bottom" | "width" | "height">;

/** True if two rectangles share more than a sliver of wall. */
function overlap(a: Patch, b: Patch) {
  const shared = (from: "left" | "bottom", size: "width" | "height") =>
    Math.min(a[from] + a[size], b[from] + b[size]) - Math.max(a[from], b[from]);
  return (
    a.wall === b.wall &&
    shared("left", "width") > FIT_TOLERANCE &&
    shared("bottom", "height") > FIT_TOLERANCE
  );
}

function blanketProblems(room: Room, blankets: Blanket[]) {
  return blankets.flatMap((blanket, i) => {
    const problems: string[] = [];
    const wall = SURFACE_LABELS[blanket.wall].toLowerCase();
    if (
      blanket.left + blanket.width >
      wallWidth(room, blanket.wall) + FIT_TOLERANCE
    ) {
      problems.push(`"${blanket.name}" runs past the end of the ${wall}.`);
    }
    if (blanket.bottom + blanket.height > room.height + FIT_TOLERANCE) {
      problems.push(`"${blanket.name}" runs past the ceiling.`);
    }
    for (const other of blankets.slice(i + 1)) {
      if (overlap(blanket, other)) {
        problems.push(
          `"${blanket.name}" and "${other.name}" overlap on the ${wall}. For a double layer, list one item with the kind "duvet".`,
        );
      }
    }
    for (const opening of room.openings) {
      if (opening.kind === "door" && overlap(blanket, opening)) {
        problems.push(
          `"${blanket.name}" covers the ${openingName(opening).toLowerCase()} on the ${wall}. Keep every exit clear.`,
        );
      }
    }
    return problems;
  });
}

/** Checks the contents of `room.json`, and lists every problem at once. */
export function readTestPlan(json: unknown): TestPlan {
  const file = fileSchema.safeParse(json);
  const problems = file.success ? [] : describe(json, file.error.issues);
  const given = json as { units?: unknown; room?: unknown } | null;
  const factor = given?.units === "ft" ? FEET : 1;
  const room = roomSchema.safeParse(scaled(given?.room, factor));
  if (!room.success) problems.push(...describe(given?.room, room.error.issues, "room."));
  if (!file.success || !room.success) throw new PlanError(problems);

  const { name, madeUp, bathroom, notes } = file.data;
  const blankets = scaled(file.data.blankets, factor);
  problems.push(...blanketProblems(room.data, blankets));
  if (problems.length > 0) throw new PlanError(problems);
  return {
    name,
    madeUp,
    bathroom,
    ...(notes ? { notes } : {}),
    room: room.data,
    blankets,
  };
}

const emptyPatch = {
  wall: null,
  left: null,
  bottom: null,
  width: null,
  height: null,
};

/** A new `room.json`. Every blank is null, so it is refused until filled in. */
export const BLANK_TEST_PLAN = {
  name: null,
  madeUp: false,
  units: null,
  bathroom: null,
  notes: "",
  room: {
    width: null,
    length: null,
    height: null,
    surfaces: {
      front: null,
      right: null,
      back: null,
      left: null,
      floor: null,
      ceiling: null,
    },
    openings: [{ kind: "door", ...emptyPatch }],
  },
  blankets: [{ name: null, kind: null, ...emptyPatch }],
};
