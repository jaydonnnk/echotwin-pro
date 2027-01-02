import { wallWidth, type Room, type Surface } from "@/room";

/**
 * Where things are in 3D, in meters, with no drawing code.
 *
 * x runs from the left wall to the right, y from the floor up, and z from the
 * front wall to the back. The corner at 0, 0, 0 is front, left, and on the floor.
 * Three.js uses the same right-handed axes.
 */
export type Vec3 = readonly [x: number, y: number, z: number];

export type Box = Pick<Room, "width" | "length" | "height">;

/** A rectangle on one surface. `Opening` and `Panel` both measure this way. */
export type Patch = {
  left: number;
  bottom: number;
  width: number;
  height: number;
};

/** One surface as a flat sheet: where it starts, and which way it runs. */
export type Frame = {
  /** The point where `left` and `bottom` are both 0. */
  origin: Vec3;
  /** The direction in which `left` grows. */
  across: Vec3;
  /** The direction in which `bottom` grows. */
  up: Vec3;
  /** The direction that points into the room. */
  inward: Vec3;
  width: number;
  height: number;
};

/**
 * On a wall, `left` starts at the left corner as seen from inside, and `bottom`
 * at the floor. The floor and ceiling share one floor plan with the front wall at
 * the top: `left` starts at the left wall, and `bottom` at the back wall.
 * So the ceiling appears mirrored to someone who looks up at it.
 */
export function surfaceFrame(room: Box, surface: Surface): Frame {
  const { width: w, length: l, height: h } = room;
  const plan = { across: [1, 0, 0], up: [0, 0, -1], width: w, height: l } as const;
  switch (surface) {
    case "floor":
      return { ...plan, origin: [0, 0, l], inward: [0, 1, 0] };
    case "ceiling":
      return { ...plan, origin: [0, h, l], inward: [0, -1, 0] };
  }
  const wall = { up: [0, 1, 0], width: wallWidth(room, surface), height: h } as const;
  switch (surface) {
    case "front":
      return { ...wall, origin: [0, 0, 0], across: [1, 0, 0], inward: [0, 0, 1] };
    case "right":
      return { ...wall, origin: [w, 0, 0], across: [0, 0, 1], inward: [-1, 0, 0] };
    case "back":
      return { ...wall, origin: [w, 0, l], across: [-1, 0, 0], inward: [0, 0, -1] };
    case "left":
      return { ...wall, origin: [0, 0, l], across: [0, 0, -1], inward: [1, 0, 0] };
  }
}

/** The 3D point at `left` and `bottom` on a surface, and `out` meters into the room. */
export function surfacePoint(
  room: Box,
  surface: Surface,
  left: number,
  bottom: number,
  out = 0,
): Vec3 {
  const { origin, across, up, inward } = surfaceFrame(room, surface);
  const along = (axis: 0 | 1 | 2) =>
    origin[axis] + left * across[axis] + bottom * up[axis] + out * inward[axis];
  return [along(0), along(1), along(2)];
}

/** True if a camera at `eye` sees the inner face of a surface. */
export function facesInward(room: Box, surface: Surface, eye: Vec3) {
  const { origin, inward } = surfaceFrame(room, surface);
  return inward.reduce((sum, n, i) => sum + n * (eye[i] - origin[i]), 0) > 0;
}

/**
 * How the room is looked at, in radians. The camera always faces the middle of
 * the room. At `turn` 0 it is behind the back wall and faces the front wall.
 * As `turn` grows, it moves toward the right wall. `tilt` is its height: above 0
 * it looks down. At `zoom` 1 the whole room just fits.
 */
export type View = { turn: number; tilt: number; zoom: number };

const DEGREE = Math.PI / 180;
/** Straight up or down has no "up" on the screen, so stop just before it. */
export const MAX_TILT = 89 * DEGREE;
export const MIN_TILT = -60 * DEGREE;
export const MIN_ZOOM = 0.6;
export const MAX_ZOOM = 5;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function limitView({ turn, tilt, zoom }: View): View {
  return {
    turn,
    tilt: clamp(tilt, MIN_TILT, MAX_TILT),
    zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM),
  };
}

/** Faces the front wall, and the side wall that has more on it. */
export function startView(room: Room): View {
  const on = (wall: Surface) =>
    room.openings.filter((opening) => opening.wall === wall).length;
  return {
    turn: (on("right") > on("left") ? -32 : 32) * DEGREE,
    tilt: 27 * DEGREE,
    zoom: 1,
  };
}

/** Looks up from below the floor, so that the ceiling shows. */
export const CEILING_TILT = -32 * DEGREE;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The smallest and largest of some numbers, as their middle and half their gap. */
function span(values: readonly number[]) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return { middle: (min + max) / 2, half: (max - min) / 2 };
}

/**
 * Where to put the camera so that the whole room just fits at zoom 1, from any
 * side. Slopes are sizes in the picture, in meters for each meter away from the
 * camera. `slopeX` and `slopeY` are how far the picture reaches from its middle.
 * Near corners look larger, so the room is not in the middle of what the camera
 * sees. `shift` is where its middle is, so that the picture can be moved there.
 */
export function cameraFor(
  room: Box,
  { turn, tilt, zoom }: View,
  slopeX: number,
  slopeY: number,
): {
  eye: Vec3;
  target: Vec3;
  distance: number;
  shift: readonly [x: number, y: number];
} {
  const target: Vec3 = [room.width / 2, room.height / 2, room.length / 2];
  const toCamera: Vec3 = [
    Math.sin(turn) * Math.cos(tilt),
    Math.sin(tilt),
    Math.cos(turn) * Math.cos(tilt),
  ];
  const right: Vec3 = [Math.cos(turn), 0, -Math.sin(turn)];
  const up: Vec3 = [
    -Math.sin(turn) * Math.sin(tilt),
    Math.cos(tilt),
    -Math.cos(turn) * Math.sin(tilt),
  ];
  const corners = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((y) =>
      [-1, 1].map((z) => {
        const corner: Vec3 = [x * target[0], y * target[1], z * target[2]];
        return {
          x: dot(corner, right),
          y: dot(corner, up),
          nearer: dot(corner, toCamera),
        };
      }),
    ),
  );
  const pictureFrom = (distance: number) => ({
    x: span(corners.map((corner) => corner.x / (distance - corner.nearer))),
    y: span(corners.map((corner) => corner.y / (distance - corner.nearer))),
  });

  // The room only shrinks with distance, so halve the gap until it just fits.
  let near = Math.max(...corners.map(({ nearer }) => nearer));
  let far = near + Math.hypot(...target) / Math.min(slopeX, slopeY);
  for (let i = 0; i < 40; i++) {
    const distance = (near + far) / 2;
    const { x, y } = pictureFrom(distance);
    if (x.half <= slopeX && y.half <= slopeY) far = distance;
    else near = distance;
  }
  const picture = pictureFrom(far);
  const distance = far / zoom;
  return {
    eye: [
      target[0] + distance * toCamera[0],
      target[1] + distance * toCamera[1],
      target[2] + distance * toCamera[2],
    ],
    target,
    distance,
    shift: [picture.x.middle, picture.y.middle],
  };
}
