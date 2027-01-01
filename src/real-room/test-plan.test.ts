import { describe, expect, it } from "vitest";
import { BLANKET_ABSORPTION } from "./blankets";
import { BLANK_TEST_PLAN, PlanError, readTestPlan } from "./test-plan";

const door = { kind: "door", wall: "front", left: 0.5, bottom: 0, width: 1, height: 2 };
const duvet = { name: "Duvet", kind: "duvet", wall: "back", left: 1, bottom: 0, width: 2, height: 2 };
const plan = {
  name: "Made-up room",
  madeUp: true,
  units: "m",
  bathroom: false,
  room: {
    width: 4,
    length: 6,
    height: 2.5,
    surfaces: {
      front: "plaster",
      right: "plaster",
      back: "plaster",
      left: "plaster",
      floor: "concrete",
      ceiling: "concrete",
    },
    openings: [door],
  },
  blankets: [duvet],
};

function problems(json: unknown) {
  try {
    readTestPlan(json);
  } catch (error) {
    if (error instanceof PlanError) return error.problems;
    throw error;
  }
  return [];
}

describe("readTestPlan", () => {
  it("keeps meters as they are", () => {
    const { room, blankets } = readTestPlan(plan);
    expect(room.length).toBe(6);
    expect(blankets[0].width).toBe(2);
  });

  it("turns feet into meters for the room, its openings, and the blankets", () => {
    const { room, blankets } = readTestPlan({
      ...plan,
      units: "ft",
      room: { ...plan.room, width: 20, length: 30, height: 10 },
    });
    expect(room.width).toBeCloseTo(6.096);
    expect(room.openings[0].height).toBeCloseTo(0.6096);
    expect(blankets[0].left).toBeCloseTo(0.3048);
  });

  it("names every blank in a new file at once", () => {
    const found = problems(BLANK_TEST_PLAN);
    expect(found).toContain("units: Not filled in.");
    expect(found).toContain("room.surfaces.front: Not filled in.");
    expect(found).toContain("blankets.0.kind: Not filled in.");
  });

  it.each([null, {}, [], "room"])("refuses %j without crashing", (json) => {
    expect(problems(json).length).toBeGreaterThan(0);
  });

  it("refuses a blanket over a door, past a wall, or past the ceiling", () => {
    const withBlanket = (change: object) => ({
      ...plan,
      blankets: [{ ...duvet, ...change }],
    });
    expect(problems(withBlanket({ wall: "front" }))[0]).toMatch(/exit clear/);
    expect(problems(withBlanket({ left: 2.5 }))[0]).toMatch(/end of the back/);
    expect(problems(withBlanket({ bottom: 1 }))[0]).toMatch(/ceiling/);
  });

  it("refuses overlapping blankets, but not ones side by side", () => {
    const two = (left: number) => ({
      ...plan,
      blankets: [{ ...duvet, left: 0 }, { ...duvet, name: "Two", left }],
    });
    expect(problems(two(1))[0]).toMatch(/overlap/);
    expect(problems(two(2))).toEqual([]);
  });
});

describe("blanket absorption", () => {
  it.each(Object.entries(BLANKET_ABSORPTION))(
    "%s has sourced values, with low below high",
    (_, { low, high }) => {
      expect(low.source).toMatch(/^https:/);
      expect(high.source).toMatch(/^https:/);
      low.values.forEach((value, band) => {
        expect(value).toBeGreaterThan(0);
        expect(high.values[band]).toBeGreaterThan(value);
        expect(high.values[band]).toBeLessThanOrEqual(1);
      });
    },
  );
});
