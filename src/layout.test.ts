import { describe, expect, it } from "vitest";
import {
  checkLayout,
  freeAreas,
  isBetter,
  orderFor,
  placementsOf,
  type Group,
  type ScoredAttempt,
} from "./layout";
import { SAMPLE_CLASSROOM as room } from "./sample-rooms";

const FOOT = 0.3048;
const group = (changes: Partial<Group> = {}): Group => ({
  treatment: "polyester-1in",
  surface: "back",
  left: 0,
  bottom: 0,
  columns: 2,
  rows: 1,
  gap: 0,
  turned: false,
  ...changes,
});
const problemsOf = (groups: Group[], budget = 50_000, where = room) =>
  checkLayout(where, groups, budget).problems.map(({ message }) => message);

describe("checkLayout", () => {
  it("accepts a layout that fits, and prices it", () => {
    const { problems, order, placements } = checkLayout(room, [group()], 124);
    expect(problems).toEqual([]);
    expect(placements).toHaveLength(2);
    expect(order.total).toBe(123.98);
  });

  it("refuses a layout that is over budget, by a cent", () => {
    expect(problemsOf([group()], 123.97)).toEqual([
      "It costs $123.98, which is $0.01 over the budget.",
    ]);
  });

  it("refuses panels over a whiteboard, and allows them right beside it", () => {
    const beside = group({ surface: "front", columns: 1, left: 7 * FOOT, bottom: 3 * FOOT });
    expect(problemsOf([beside])).toEqual([]);
    expect(problemsOf([{ ...beside, left: 7.5 * FOOT }])).toEqual([
      'Panels cover "Whiteboard" on the front wall.',
    ]);
  });

  it("allows a group whose gap goes around an opening", () => {
    const around = group({
      surface: "front", left: 7 * FOOT, bottom: 3 * FOOT, gap: 12 * FOOT,
    });
    expect(problemsOf([around])).toEqual([]);
  });

  it("refuses panels past any edge", () => {
    for (const change of [{ left: -0.1 }, { bottom: -0.1 }, { rows: 3 }, { columns: 16 }]) {
      expect(problemsOf([group(change)])).toContain(
        "Some panels run past the edge of the back wall.",
      );
    }
  });

  it("refuses groups that overlap, and allows ones that touch", () => {
    expect(problemsOf([group(), group({ left: 4 * FOOT })])).toEqual([]);
    expect(problemsOf([group(), group({ left: 1 })])).toEqual([
      "Some panels overlap each other on the back wall.",
    ]);
  });

  it("refuses the floor, and surfaces that cannot hold panels", () => {
    expect(problemsOf([group({ surface: "floor" })])).toEqual([
      "Panels cannot go on the floor.",
    ]);
    const tiled = { ...room, surfaces: { ...room.surfaces, ceiling: "acoustic-tile" as const } };
    expect(problemsOf([group({ surface: "ceiling" })])).toEqual([]);
    expect(problemsOf([group({ surface: "ceiling" })], 50_000, tiled)[0]).toContain(
      "cannot hold panels",
    );
  });

  it("refuses bad numbers without crashing", () => {
    for (const change of [
      { columns: 0 }, { rows: 1.5 }, { columns: -1 }, { left: NaN }, { gap: -1 }, { columns: 1e9 },
      { columns: Infinity },
    ]) {
      expect(problemsOf([group(change)])).toHaveLength(1);
    }
    expect(problemsOf([])).toEqual(["The layout has no panels."]);
  });
});

describe("placementsOf", () => {
  it("lays panels out in columns and rows, with gaps, and turns them", () => {
    const placed = placementsOf([group({ columns: 2, rows: 2, gap: 0.1, turned: true })]);
    expect(placed).toHaveLength(4);
    expect(placed[3].left).toBeCloseTo(4 * FOOT + 0.1);
    expect(placed[3].bottom).toBeCloseTo(2 * FOOT + 0.1);
  });
});

describe("orderFor", () => {
  const felt = (count: number, surface: Group["surface"] = "back") =>
    placementsOf([group({ treatment: "felt-1in", columns: count, surface })]);

  it("buys whole packs, and adds the fee for a small order", () => {
    expect(orderFor(felt(1))).toMatchObject({ fee: 165, total: 745 });
    expect(orderFor(felt(4)).total).toBe(745);
    expect(orderFor(felt(5)).total).toBe(1325);
    expect(orderFor(felt(9))).toMatchObject({ fee: 0, total: 1740 });
  });

  it("adds fixings by surface", () => {
    const one = (surface: Group["surface"]) =>
      orderFor(placementsOf([group({ treatment: "fabric-2x4-2in", columns: 1, surface })])).total;
    expect(one("back")).toBe(121.99);
    expect(one("ceiling")).toBe(123.99);
  });

  it("charges nothing for nothing", () => {
    expect(orderFor([])).toEqual({ lines: [], fee: 0, total: 0 });
  });
});

describe("freeAreas", () => {
  it("finds the largest areas around a whiteboard", () => {
    const areas = freeAreas(room, "front").map(({ left, bottom, width, height }) =>
      [left, bottom, width, height].map((n) => Math.round((n / FOOT) * 10) / 10),
    );
    expect(areas).toHaveLength(4);
    expect(areas).toEqual(
      expect.arrayContaining([
        [0, 0, 30, 3],
        [0, 7, 30, 2.5],
        [0, 0, 9, 9.5],
        [21, 0, 9, 9.5],
      ]),
    );
  });

  it("gives the whole of a clear surface, and none of a blocked one", () => {
    expect(freeAreas(room, "ceiling")).toHaveLength(1);
    expect(freeAreas(room, "floor")).toEqual([]);
  });
});

describe("isBetter", () => {
  const plan = (reverbTime: number, cost: number): ScoredAttempt => ({
    idea: "",
    placements: [],
    cost,
    result: { reverbTime, reverbTimes: [0, 0, 0, 0], sti: 0 },
  });

  it("prefers the target, then the lower cost, and then less echo", () => {
    expect(isBetter(plan(0.59, 900), plan(0.61, 100))).toBe(true);
    expect(isBetter(plan(0.604, 900), plan(0.606, 100))).toBe(true);
    expect(isBetter(plan(0.58, 800), plan(0.4, 900))).toBe(true);
    expect(isBetter(plan(0.8, 900), plan(0.9, 100))).toBe(true);
    expect(isBetter(plan(0.805, 100), plan(0.8, 900))).toBe(true);
    expect(isBetter(plan(0.9, 100), plan(0.8, 900))).toBe(false);
    expect(isBetter(plan(0.5, 900), plan(0.55, 900))).toBe(true);
    expect(isBetter(plan(0.55, 900), plan(0.5, 900))).toBe(false);
  });
});
