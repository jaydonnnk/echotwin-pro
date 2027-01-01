import { describe, expect, it } from "vitest";
import saved from "./fixtures/drawn-classroom.json";
import { fitOpenings, openingName, roomSchema, type Opening, type Room } from "./room";

const door: Opening = {
  kind: "door",
  wall: "right",
  left: 1,
  bottom: 0,
  width: 0.9,
  height: 2,
};
const room: Room = {
  width: 6,
  length: 4,
  height: 2.7,
  surfaces: {
    front: "drywall",
    right: "drywall",
    back: "drywall",
    left: "glass",
    floor: "vinyl",
    ceiling: "acoustic-tile",
  },
  openings: [door],
};
const withDoor = (change: Partial<Opening>): Room => ({
  ...room,
  openings: [{ ...door, ...change }],
});

describe("roomSchema", () => {
  it("accepts a room whose openings fit", () => {
    expect(roomSchema.safeParse(room).success).toBe(true);
  });

  it.each(saved.drafts)(
    "accepts a saved live reply from $photos photos",
    ({ room }) => {
      expect(roomSchema.safeParse(room).success).toBe(true);
    },
  );

  it("measures side walls by the room's length, not its width", () => {
    // 3.5 + 0.9 = 4.4 m fits the 6 m front wall but not the 4 m right wall.
    expect(roomSchema.safeParse(withDoor({ left: 3.5 })).success).toBe(false);
    expect(
      roomSchema.safeParse(withDoor({ left: 3.5, wall: "front" })).success,
    ).toBe(true);
  });

  it("points at the field that is wrong", () => {
    const result = roomSchema.safeParse(withDoor({ bottom: 1 }));
    expect(result.error?.issues[0]?.path).toEqual(["openings", 0, "height"]);
  });
});

describe("openingName", () => {
  it.each([
    ["air conditioner", "Air conditioner"],
    ["  ", "Other"],
    [undefined, "Other"],
    ["x".repeat(99), "X" + "x".repeat(39)],
  ])("turns %j into %j", (name, expected) => {
    expect(openingName({ kind: "other", name })).toBe(expected);
  });
});

describe("fitOpenings", () => {
  it("leaves openings that fit alone", () => {
    expect(fitOpenings(room)).toEqual(room);
  });

  it("trims an opening that runs past its wall", () => {
    const fitted = fitOpenings(withDoor({ left: 3.5, height: 5 }));
    expect(fitted.openings[0]).toMatchObject({ left: 3.5, width: 0.5, height: 2.7 });
    expect(roomSchema.safeParse(fitted).success).toBe(true);
  });

  it("trims an opening that starts before the corner or below the floor", () => {
    const fitted = fitOpenings(withDoor({ left: -0.25, bottom: -0.5 }));
    expect(fitted.openings[0]).toMatchObject({ left: 0, width: 0.65, bottom: 0, height: 1.5 });
    expect(roomSchema.safeParse(fitted).success).toBe(true);
  });

  it("drops an opening that is off the wall entirely", () => {
    expect(fitOpenings(withDoor({ left: 9 })).openings).toEqual([]);
  });
});
