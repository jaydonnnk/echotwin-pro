// Temporary: times the simulator on Vercel for step 2a. Removed right after.
import { cpus } from "node:os";
import type { Panel } from "@/acoustics/simulate";
import { simulate } from "@/acoustics/simulate";
import { SURFACES, type Material, type Room } from "@/room";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const box = (width: number, length: number, height: number, material: Material): Room => ({
  width,
  length,
  height,
  surfaces: Object.fromEntries(
    SURFACES.map((surface) => [surface, material]),
  ) as Room["surfaces"],
  openings: [],
});
const classroom: Room = {
  ...box(9.144, 9.144, 2.743, "painted-brick"),
  openings: [
    { kind: "door", wall: "right", left: 0.5, bottom: 0, width: 0.9, height: 2 },
    { kind: "whiteboard", wall: "front", left: 2, bottom: 0.9, width: 4, height: 1.2 },
    { kind: "window", wall: "left", left: 1, bottom: 1, width: 3, height: 1.2 },
    { kind: "window", wall: "left", left: 5, bottom: 1, width: 3, height: 1.2 },
  ],
};
const panels: Panel[] = Array.from({ length: 12 }, (_, i) => ({
  surface: i < 6 ? "back" : "ceiling",
  left: 0.3 + (i % 6) * 1.4,
  bottom: 1,
  width: 1.2,
  height: 0.6,
  absorption: [0.8, 0.9, 0.9, 0.9],
}));
const cases: [string, Room, Panel[]][] = [
  ["tiled bathroom", box(1.8, 2.4, 2.4, "tile"), []],
  ["tiled room, 12 panels", box(9, 9, 2.4, "tile"), panels],
  ["tiled hall, largest room", box(40, 40, 12, "tile"), []],
  ["classroom, bare", classroom, []],
  ["classroom, 12 panels", classroom, panels],
];
let calls = 0;

export function GET() {
  const results = cases.map(([name, room, layout]) => {
    const ms: number[] = [];
    let result;
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      result = simulate(room, layout);
      ms.push(Math.round(performance.now() - start));
    }
    return { name, ms, result };
  });
  return Response.json({
    firstCall: calls++ === 0,
    region: process.env.VERCEL_REGION,
    cpu: cpus()[0]?.model,
    cpus: cpus().length,
    node: process.version,
    results,
  });
}
