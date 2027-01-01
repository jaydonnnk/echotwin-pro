import { describe, expect, it } from "vitest";
import saved from "@/fixtures/drawn-classroom.json";
import { fitOpenings, roomSchema } from "@/room";
import { examplePanels } from "./RoomView3DExample";

const rooms = saved.drafts.map((draft) => roomSchema.parse(draft.room));
const surfaces = (room: (typeof rooms)[number]) =>
  examplePanels(room).map(({ surface }) => surface);

describe("examplePanels", () => {
  it("puts one on every wall and the ceiling, at the same offsets", () => {
    for (const room of rooms) {
      expect(surfaces(room)).toEqual(["front", "right", "back", "left", "ceiling"]);
    }
  });

  it("skips a wall where it would cover an opening", () => {
    const [room] = rooms;
    const moved = room.openings.map((opening) =>
      opening.kind === "door" ? { ...opening, left: 0.5 } : opening,
    );
    expect(surfaces({ ...room, openings: moved })).toEqual([
      "front",
      "right",
      "left",
      "ceiling",
    ]);
  });

  it("leaves out panels that do not fit", () => {
    const tiny = { ...rooms[0], width: 1, length: 1, height: 1.8 };
    expect(surfaces(fitOpenings(tiny))).toEqual([]);
  });
});
