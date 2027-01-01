import * as z from "zod";

/**
 * The room model shared by the server and the browser.
 * All lengths are in meters. The screen converts to feet.
 *
 * The front wall is the one facing the camera in photo 1. "Right", "back", and
 * "left" follow clockwise, as seen by someone standing inside facing the front.
 */

export const WALLS = ["front", "right", "back", "left"] as const;
export const SURFACES = [...WALLS, "floor", "ceiling"] as const;

export const SURFACE_LABELS: Record<Surface, string> = {
  front: "Front wall",
  right: "Right wall",
  back: "Back wall",
  left: "Left wall",
  floor: "Floor",
  ceiling: "Ceiling",
};

export const MATERIAL_LABELS = {
  drywall: "Painted drywall",
  plaster: "Plaster on masonry",
  brick: "Bare brick or block",
  "painted-brick": "Painted brick or block",
  concrete: "Smooth concrete",
  tile: "Ceramic tile or stone",
  glass: "Glass",
  "wood-panel": "Wood paneling",
  "wood-floor": "Wood floor",
  vinyl: "Vinyl or linoleum",
  carpet: "Carpet",
  "acoustic-tile": "Acoustic ceiling tile",
  curtain: "Heavy curtain",
} as const;

export const OPENING_LABELS = {
  door: "Door",
  window: "Window",
  whiteboard: "Whiteboard",
  other: "Other",
} as const;

export type Wall = (typeof WALLS)[number];
export type Surface = (typeof SURFACES)[number];
export type Material = keyof typeof MATERIAL_LABELS;
export type OpeningKind = keyof typeof OPENING_LABELS;

const keys = <K extends string>(labels: Record<K, string>) =>
  Object.keys(labels) as [K, ...K[]];
export const MATERIALS = keys<Material>(MATERIAL_LABELS);
export const OPENING_KINDS = keys<OpeningKind>(OPENING_LABELS);

const materialSchema = z.enum(MATERIALS);

/*
 * These two shapes are sent to Gemini, so they hold no number or length limits.
 * With limits, Gemini refuses the format: "too many states for serving".
 * `roomSchema` below adds the limits, and every room must pass it.
 */
const openingShape = z.object({
  kind: z.enum(OPENING_KINDS),
  name: z
    .string()
    .optional()
    .describe("What it is, in one to three plain words, such as: Mirror"),
  wall: z.enum(WALLS),
  left: z
    .number()
    .describe("Distance from the wall's left corner, seen from inside"),
  bottom: z.number().describe("Distance from the floor to the lower edge"),
  width: z.number(),
  height: z.number(),
});

const roomShape = z.object({
  width: z.number().describe("Length of the front wall"),
  length: z.number().describe("Distance from the front wall to the back wall"),
  height: z.number(),
  surfaces: z.object({
    front: materialSchema,
    right: materialSchema,
    back: materialSchema,
    left: materialSchema,
    floor: materialSchema,
    ceiling: materialSchema,
  }),
  openings: z.array(openingShape),
});

export type Opening = z.infer<typeof openingShape>;
export type Room = z.infer<typeof roomShape>;

export function wallWidth(room: Pick<Room, "width" | "length">, wall: Wall) {
  return wall === "front" || wall === "back" ? room.width : room.length;
}

/** Slack for feet rounded to one decimal place. */
const FIT_TOLERANCE = 0.05;

const side = z
  .number()
  .min(1, "Enter 3.3 ft or more.")
  .max(40, "Enter 131 ft or less.");
const offset = z.number().min(0, "Enter 0 or more.");
const extent = z.number().positive("Enter more than 0.");

const limitedRoom = roomShape.extend({
  width: side,
  length: side,
  height: z
    .number()
    .min(1.8, "Enter 6 ft or more.")
    .max(12, "Enter 39 ft or less."),
  openings: z
    .array(
      openingShape.extend({
        left: offset,
        bottom: offset,
        width: extent,
        height: extent,
      }),
    )
    .max(30),
});

/** A complete room: in range, with every opening inside its wall. */
export const roomSchema = limitedRoom.superRefine((room, ctx) => {
  room.openings.forEach((opening, i) => {
    if (
      opening.left + opening.width >
      wallWidth(room, opening.wall) + FIT_TOLERANCE
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["openings", i, "width"],
        message: "This runs past the end of the wall.",
      });
    }
    if (opening.bottom + opening.height > room.height + FIT_TOLERANCE) {
      ctx.addIssue({
        code: "custom",
        path: ["openings", i, "height"],
        message: "This runs past the ceiling.",
      });
    }
  });
});

/** What Gemini is asked to return. */
export const roomReadingSchema = z.object({
  isRoom: z.boolean().describe("False if the photos do not show an indoor room"),
  sizeBasis: z
    .string()
    .describe(
      "The objects used to judge the size, with their sizes in feet, as a phrase such as: the door (6.7 ft tall) and the ceiling tiles (2 ft square)",
    ),
  unseen: z
    .array(z.enum(SURFACES))
    .describe("Surfaces that no photo shows, so their material is a guess"),
  room: roomShape,
});

/** Gemini's unconfirmed guess at a room. */
export type RoomDraft = { room: Room; sizeBasis: string; unseen: Surface[] };

const MAX_NAME_LENGTH = 40;

/** The specific name if there is one, such as "Mirror", or else the kind. */
export function openingName({ kind, name }: Pick<Opening, "kind" | "name">) {
  const text = name?.trim().slice(0, MAX_NAME_LENGTH);
  return text ? text[0]!.toUpperCase() + text.slice(1) : OPENING_LABELS[kind];
}

/** The part of a span that lies between 0 and `max`. */
function clip(start: number, size: number, max: number) {
  const from = Math.max(0, start);
  return { start: from, size: Math.min(size - (from - start), max - from) };
}

/** Trims openings to their wall, and drops any with nothing left. */
export function fitOpenings(room: Room): Room {
  const openings = room.openings.flatMap((opening) => {
    const across = clip(
      opening.left,
      opening.width,
      wallWidth(room, opening.wall),
    );
    const up = clip(opening.bottom, opening.height, room.height);
    return across.size >= 0.1 && up.size >= 0.1
      ? [
          {
            ...opening,
            left: across.start,
            width: across.size,
            bottom: up.start,
            height: up.size,
          },
        ]
      : [];
  });
  return { ...room, openings };
}
