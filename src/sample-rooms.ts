import type { Room } from "@/room";

const FOOT = 0.3048;
const feet = (left: number, bottom: number, width: number, height: number) => ({
  left: left * FOOT,
  bottom: bottom * FOOT,
  width: width * FOOT,
  height: height * FOOT,
});

/** An invented classroom with hard surfaces. It is not a real, measured room. */
export const SAMPLE_CLASSROOM: Room = {
  width: 30 * FOOT,
  length: 28 * FOOT,
  height: 9.5 * FOOT,
  surfaces: {
    front: "painted-brick",
    right: "painted-brick",
    back: "painted-brick",
    left: "painted-brick",
    floor: "vinyl",
    ceiling: "drywall",
  },
  openings: [
    { kind: "whiteboard", name: "Whiteboard", wall: "front", ...feet(9, 3, 12, 4) },
    { kind: "door", name: "Door", wall: "right", ...feet(2, 0, 3, 7) },
    { kind: "window", name: "Window 1", wall: "left", ...feet(2.5, 3, 6, 4.5) },
    { kind: "window", name: "Window 2", wall: "left", ...feet(11, 3, 6, 4.5) },
    { kind: "window", name: "Window 3", wall: "left", ...feet(19.5, 3, 6, 4.5) },
    { kind: "other", name: "Notice board", wall: "back", ...feet(10, 3, 8, 4) },
  ],
};
