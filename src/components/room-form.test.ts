import { describe, expect, it } from "vitest";
import { fitWithin } from "./photos";
import { BLANK_ROOM, formFromRoom, roomFromForm } from "./room-form";

const form = () =>
  formFromRoom({
    ...BLANK_ROOM,
    openings: [
      { kind: "door", wall: "left", left: 1, bottom: 0, width: 0.9, height: 2.03 },
    ],
  });

describe("room form", () => {
  it("shows feet and gives back meters", () => {
    expect(form()).toMatchObject({ width: "30", length: "30", height: "9" });
    const { room } = roomFromForm(form());
    expect(room?.width).toBeCloseTo(9.144);
    expect(room?.openings[0]?.height).toBeCloseTo(2.03, 1);
  });

  it("still accepts an opening that exactly fills its wall after rounding", () => {
    const full = formFromRoom({
      ...BLANK_ROOM,
      width: 6.11,
      openings: [
        { kind: "window", wall: "front", left: 1.06, bottom: 1, width: 5.05, height: 1.7432 },
      ],
    });
    expect(roomFromForm(full).errors).toEqual({});
  });

  it.each(["", "abc", "1e999"])("rejects %j as a height", (height) => {
    const { room, errors } = roomFromForm({ ...form(), height });
    expect(room).toBeUndefined();
    expect(errors).toEqual({ height: "Enter a number." });
  });

  it("names the opening that no longer fits after the room shrinks", () => {
    const { errors } = roomFromForm({ ...form(), length: "5" });
    expect(Object.keys(errors)).toEqual(["openings.0.width"]);
  });
});

describe("fitWithin", () => {
  it.each([
    [4032, 3024, { width: 1024, height: 768 }],
    [3024, 4032, { width: 768, height: 1024 }],
    [800, 600, { width: 800, height: 600 }],
    [9000, 2, { width: 1024, height: 1 }],
  ])("fits %i x %i", (width, height, expected) => {
    expect(fitWithin(width, height, 1024)).toEqual(expected);
  });
});
