import {
  roomSchema,
  type Opening,
  type OpeningKind,
  type Room,
  type Surface,
  type Material,
  type Wall,
} from "@/room";

const METERS_PER_FOOT = 0.3048;

/** What is typed in the form: feet, kept as text so half-typed numbers survive. */
export type OpeningForm = {
  id: number;
  kind: OpeningKind;
  name?: string;
  wall: Wall;
  left: string;
  bottom: string;
  width: string;
  height: string;
};
export type RoomForm = {
  width: string;
  length: string;
  height: string;
  surfaces: Record<Surface, Material>;
  openings: OpeningForm[];
};

/** Keys are paths such as "height" or "openings.0.left". */
export type FormErrors = Record<string, string>;

const toFeet = (meters: number) =>
  String(Math.round((meters / METERS_PER_FOOT) * 10) / 10);
const toMeters = (feet: string) =>
  feet.trim() === "" ? NaN : Number(feet) * METERS_PER_FOOT;

export function formFromRoom(room: Room): RoomForm {
  return {
    width: toFeet(room.width),
    length: toFeet(room.length),
    height: toFeet(room.height),
    surfaces: { ...room.surfaces },
    openings: room.openings.map((opening, id) => ({
      id,
      kind: opening.kind,
      name: opening.name,
      wall: opening.wall,
      left: toFeet(opening.left),
      bottom: toFeet(opening.bottom),
      width: toFeet(opening.width),
      height: toFeet(opening.height),
    })),
  };
}

export function roomFromForm(form: RoomForm): {
  room?: Room;
  errors: FormErrors;
} {
  const result = roomSchema.safeParse({
    width: toMeters(form.width),
    length: toMeters(form.length),
    height: toMeters(form.height),
    surfaces: form.surfaces,
    openings: form.openings.map(
      (opening): Opening => ({
        kind: opening.kind,
        name: opening.name,
        wall: opening.wall,
        left: toMeters(opening.left),
        bottom: toMeters(opening.bottom),
        width: toMeters(opening.width),
        height: toMeters(opening.height),
      }),
    ),
  });
  if (result.success) return { room: result.data, errors: {} };

  const errors: FormErrors = {};
  for (const issue of result.error.issues) {
    errors[issue.path.join(".")] ??=
      issue.code === "invalid_type" ? "Enter a number." : issue.message;
  }
  return { errors };
}

/** A starting point for people who would rather type the room in. */
export const BLANK_ROOM: Room = {
  width: 9.144,
  length: 9.144,
  height: 2.7432,
  surfaces: {
    front: "drywall",
    right: "drywall",
    back: "drywall",
    left: "drywall",
    floor: "vinyl",
    ceiling: "drywall",
  },
  openings: [],
};
