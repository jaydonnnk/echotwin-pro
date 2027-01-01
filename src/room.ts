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
  other: "Something else",
} as const;

export type Wall = (typeof WALLS)[number];
export type Surface = (typeof SURFACES)[number];
export type Material = keyof typeof MATERIAL_LABELS;
export type OpeningKind = keyof typeof OPENING_LABELS;

const keys = <K extends string>(labels: Record<K, string>) =>
  Object.keys(labels) as [K, ...K[]];
export const MATERIALS = keys<Material>(MATERIAL_LABELS);
export const OPENING_KINDS = keys<OpeningKind>(OPENING_LABELS);

const side = z
  .number()
  .min(1, "Enter 3.3 ft or more.")
  .max(40, "Enter 131 ft or less.");

const materialSchema = z.enum(MATERIALS);

/** An area on a wall that treatment must not cover. */
export const openingSchema = z.object({
  kind: z.enum(OPENING_KINDS),
  wall: z.enum(WALLS),
  left: z
    .number()
    .min(0, "Enter 0 or more.")
    .describe("Distance from the wall's left corner, seen from inside"),
  bottom: z
    .number()
    .min(0, "Enter 0 or more.")
    .describe("Distance from the floor to the lower edge"),
  width: z.number().positive("Enter more than 0."),
  height: z.number().positive("Enter more than 0."),
});

const roomShape = z.object({
  width: side.describe("Length of the front wall"),
  length: side.describe("Distance from the front wall to the back wall"),
  height: z
    .number()
    .min(1.8, "Enter 6 ft or more.")
    .max(12, "Enter 39 ft or less."),
  surfaces: z.object({
    front: materialSchema,
    right: materialSchema,
    back: materialSchema,
    left: materialSchema,
    floor: materialSchema,
    ceiling: materialSchema,
  }),
  openings: z.array(openingSchema).max(30),
});

export type Opening = z.infer<typeof openingSchema>;
export type Room = z.infer<typeof roomShape>;

export function wallWidth(room: Pick<Room, "width" | "length">, wall: Wall) {
  return wall === "front" || wall === "back" ? room.width : room.length;
}

/** Slack for feet rounded to one decimal place. */
const FIT_TOLERANCE = 0.05;

/** A complete room: in range, with every opening inside its wall. */
export const roomSchema = roomShape.superRefine((room, ctx) => {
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
  room: roomShape,
});

/** Gemini's unconfirmed guess at a room. */
export type RoomDraft = { room: Room; sizeBasis: string };

/** Trims openings to their wall, and drops any with nothing left. */
export function fitOpenings(room: Room): Room {
  const openings = room.openings.flatMap((opening) => {
    const left = Math.min(opening.left, wallWidth(room, opening.wall));
    const bottom = Math.min(opening.bottom, room.height);
    const width = Math.min(
      opening.width,
      wallWidth(room, opening.wall) - left,
    );
    const height = Math.min(opening.height, room.height - bottom);
    return width >= 0.1 && height >= 0.1
      ? [{ ...opening, left, bottom, width, height }]
      : [];
  });
  return { ...room, openings };
}
