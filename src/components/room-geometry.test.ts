import { describe, expect, it } from "vitest";
import saved from "@/fixtures/drawn-classroom.json";
import { roomSchema, SURFACES, WALLS, type Surface } from "@/room";
import {
  cameraFor,
  facesInward,
  limitView,
  MAX_TILT,
  MAX_ZOOM,
  startView,
  surfaceFrame,
  surfacePoint,
  type Vec3,
} from "./room-geometry";

// Three different sizes, so that swapping any two axes fails a test.
const room = { width: 6, length: 9, height: 3 };
const middle: Vec3 = [3, 1.5, 4.5];

const at = (surface: Surface, left: number, bottom: number, out?: number) =>
  surfacePoint(room, surface, left, bottom, out).map((n) => n + 0);
const cross = (a: Vec3, b: Vec3) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

describe("surfacePoint", () => {
  // x: left wall to right. y: floor up. z: front wall to back.
  it.each<[Surface, string, number[]]>([
    ["front", "1 m from the left wall", [1, 2, 0]],
    ["right", "1 m from the front wall", [6, 2, 1]],
    ["back", "1 m from the right wall", [5, 2, 9]],
    ["left", "1 m from the back wall", [0, 2, 8]],
    ["floor", "1 m from the left wall, 2 m from the back", [1, 0, 7]],
    ["ceiling", "1 m from the left wall, 2 m from the back", [1, 3, 7]],
  ])("puts left 1, bottom 2 on the %s: %s", (surface, _where, point) => {
    expect(at(surface, 1, 2)).toEqual(point);
  });

  it("moves into the room by `out`, from every surface", () => {
    for (const surface of SURFACES) {
      const on = at(surface, 1, 1);
      const off = at(surface, 1, 1, 0.5);
      const gap = (p: number[]) => Math.hypot(...p.map((n, i) => n - middle[i]));
      expect(gap(off)).toBeLessThan(gap(on));
      expect(Math.hypot(...off.map((n, i) => n - on[i]))).toBeCloseTo(0.5);
    }
  });

  it("joins each wall's right edge to the next wall's left edge, clockwise", () => {
    WALLS.forEach((wall, i) => {
      const next = WALLS[(i + 1) % 4];
      const { width } = surfaceFrame(room, wall);
      for (const height of [0, 1.2, 3]) {
        expect(at(wall, width, height)).toEqual(at(next, 0, height));
      }
    });
  });

  it.each([
    // The plan is drawn with the front wall at the top.
    { plan: [0, 9], wall: "front", left: 0 },
    { plan: [6, 9], wall: "right", left: 0 },
    { plan: [6, 0], wall: "back", left: 0 },
    { plan: [0, 0], wall: "left", left: 0 },
  ] as const)(
    "meets the $wall wall's left corner at $plan on the floor and ceiling",
    ({ plan: [left, bottom], wall }) => {
      expect(at("floor", left, bottom)).toEqual(at(wall, 0, 0));
      expect(at("ceiling", left, bottom)).toEqual(at(wall, 0, 3));
    },
  );

  it("puts the ceiling straight above the same spot on the floor", () => {
    const [x, , z] = at("floor", 1.5, 2.5);
    expect(at("ceiling", 1.5, 2.5)).toEqual([x, 3, z]);
  });
});

describe("surfaceFrame", () => {
  it("is not mirrored for someone inside, except the ceiling's floor plan", () => {
    for (const surface of SURFACES) {
      const { across, up, inward } = surfaceFrame(room, surface);
      const sign = surface === "ceiling" ? -1 : 1;
      expect(cross(across, up).map((n) => n * sign + 0)).toEqual([...inward]);
    }
  });

  it("covers each surface at its real size", () => {
    const sizes = SURFACES.map((surface) => {
      const { width, height } = surfaceFrame(room, surface);
      return [surface, width, height];
    });
    expect(sizes).toEqual([
      ["front", 6, 3],
      ["right", 9, 3],
      ["back", 6, 3],
      ["left", 9, 3],
      ["floor", 6, 9],
      ["ceiling", 6, 9],
    ]);
  });
});

describe("facesInward", () => {
  const seen = (eye: Vec3) =>
    SURFACES.filter((surface) => facesInward(room, surface, eye));

  it("hides only the surfaces that are in the way", () => {
    expect(seen(middle)).toEqual([...SURFACES]);
    // Behind the back wall, past the right wall, above the ceiling.
    expect(seen([12, 9, 20])).toEqual(["front", "left", "floor"]);
    // In front of the front wall, past the left wall, below the floor.
    expect(seen([-12, -9, -20])).toEqual(["right", "back", "ceiling"]);
  });
});

describe("cameraFor", () => {
  const slopeX = 0.5;
  const slopeY = 0.3;
  const views = [-150, -90, -32, 0, 32, 45, 90, 180].flatMap((turn) =>
    [-60, -32, 0, 27, 89].map((tilt) => ({
      turn: (turn * Math.PI) / 180,
      tilt: (tilt * Math.PI) / 180,
      zoom: 1,
    })),
  );

  it("fits the whole room in the picture, in its middle, from any side", () => {
    for (const view of views) {
      const { eye, target, distance, shift } = cameraFor(room, view, slopeX, slopeY);
      const unit = (v: number[]) => v.map((n) => n / Math.hypot(...v)) as unknown as Vec3;
      const ahead = unit(target.map((n, i) => n - eye[i]));
      const right = unit(cross(ahead, [0, 1, 0]));
      const up = cross(right, ahead);
      const along = (v: readonly number[], p: number[]) =>
        v.reduce((sum, n, i) => sum + n * (p[i] - eye[i]), 0);
      const corners = [0, 6].flatMap((x) =>
        [0, 3].flatMap((y) => [0, 9].map((z) => [x, y, z])),
      );
      // Each corner's place in the picture, where the edges are at -1 and 1.
      const [across, high] = ([[right, slopeX], [up, slopeY]] as const).map(
        ([axis, slope], i) =>
          corners.map((corner) => {
            expect(along(ahead, corner)).toBeGreaterThan(0);
            return (along(axis, corner) / along(ahead, corner) - shift[i]) / slope;
          }),
      );
      for (const places of [across, high]) {
        expect(Math.max(...places)).toBeCloseTo(-Math.min(...places), 6);
      }
      expect(Math.max(...across, ...high)).toBeCloseTo(1, 6);
      expect(Math.hypot(...eye.map((n, i) => n - target[i]))).toBeCloseTo(distance);
    }
  });

  it("starts behind the back wall, and turns toward the right wall", () => {
    const eye = (turn: number) =>
      cameraFor(room, { turn, tilt: 0, zoom: 1 }, slopeX, slopeY).eye;
    expect(eye(0)[0]).toBeCloseTo(3);
    expect(eye(0)[2]).toBeGreaterThan(9);
    expect(eye(Math.PI / 2)[0]).toBeGreaterThan(6);
    expect(eye(Math.PI / 2)[2]).toBeCloseTo(4.5);
  });

  it("gets closer as the zoom grows", () => {
    const near = cameraFor(room, { ...views[0], zoom: 2 }, slopeX, slopeY);
    const far = cameraFor(room, views[0], slopeX, slopeY);
    expect(near.distance).toBeCloseTo(far.distance / 2);
  });
});

describe("views", () => {
  it("limits tilt and zoom, but not turning", () => {
    expect(limitView({ turn: 20, tilt: 9, zoom: 99 })).toEqual({
      turn: 20,
      tilt: MAX_TILT,
      zoom: MAX_ZOOM,
    });
  });

  it("starts with the front wall and the busier side wall in view", () => {
    const sides = saved.drafts.map((draft) => {
      const parsed = roomSchema.parse(draft.room);
      const { eye } = cameraFor(parsed, startView(parsed), 0.5, 0.3);
      return SURFACES.filter((surface) => facesInward(parsed, surface, eye));
    });
    expect(sides).toEqual(Array(4).fill(["front", "left", "floor"]));

    const windowed = roomSchema.parse(saved.drafts[0].room);
    windowed.openings.forEach((opening) => {
      if (opening.wall === "left") opening.wall = "right";
    });
    const { eye } = cameraFor(windowed, startView(windowed), 0.5, 0.3);
    expect(facesInward(windowed, "right", eye)).toBe(true);
    expect(facesInward(windowed, "left", eye)).toBe(false);
  });
});
