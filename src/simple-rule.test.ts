import { describe, expect, it } from "vitest";
import { treatment } from "./catalog";
import { blockedReason, reachesTarget, type Placement } from "./layout";
import type { Room } from "./room";
import { SAMPLE_CLASSROOM as room } from "./sample-rooms";
import { costToReachTarget, simpleRule } from "./simple-rule";

/** Every rule of `checkLayout`, for panels that are not in groups. */
function expectAllowed(where: Room, placements: readonly Placement[]) {
  const hits = (a: Omit<Placement, "surface" | "treatment">, b: typeof a) =>
    a.left < b.left + b.width - 0.005 && b.left < a.left + a.width - 0.005 &&
    a.bottom < b.bottom + b.height - 0.005 && b.bottom < a.bottom + a.height - 0.005;
  placements.forEach((panel, i) => {
    expect(blockedReason(where, panel.surface)).toBeNull();
    expect(panel.left).toBeGreaterThanOrEqual(0);
    expect(panel.bottom).toBeGreaterThanOrEqual(0);
    for (const opening of where.openings) {
      expect(opening.wall === panel.surface && hits(panel, opening)).toBe(false);
    }
    for (const other of placements.slice(i + 1)) {
      expect(other.surface === panel.surface && hits(panel, other)).toBe(false);
    }
  });
}

describe("simpleRule", () => {
  it.each([100, 500, 1000, 2500, 6000])("gives an allowed plan for $%i", (budget) => {
    const plan = simpleRule(room, budget)!;
    expect(plan.cost).toBeLessThanOrEqual(budget);
    expect(plan.placements.length).toBeGreaterThan(0);
    expect(new Set(plan.placements.map((p) => p.treatment)).size).toBe(1);
    expectAllowed(room, plan.placements);
  });

  it("starts with the largest free wall", () => {
    expect(simpleRule(room, 300)!.placements[0].surface).toBe("back");
  });

  it("buys nothing when the budget is too small", () => {
    expect(simpleRule(room, 50)).toBeNull();
  });

  it("stops once the target is reached", () => {
    const cost = costToReachTarget(room)!;
    const plan = simpleRule(room, 50_000)!;
    expect(reachesTarget(plan.result)).toBe(true);
    expect(plan.cost).toBeLessThan(20_000);
    expect(cost).toBeLessThanOrEqual(plan.cost);
  });

  it("puts up every panel in the packs it buys, if there is room", () => {
    const plan = simpleRule(room, 50_000)!;
    const { pack } = treatment(plan.placements[0].treatment);
    expect(plan.placements.length % pack).toBe(0);
  });

  it("says so when no amount of treatment would do", () => {
    const sealed: Room = {
      ...room,
      openings: [],
      surfaces: {
        front: "glass", right: "glass", back: "glass", left: "glass",
        floor: "tile", ceiling: "glass",
      },
    };
    expect(costToReachTarget(sealed)).toBeNull();
    expect(simpleRule(sealed, 5000)).toBeNull();
  });
});
