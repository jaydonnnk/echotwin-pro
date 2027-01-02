import { describe, expect, it } from "vitest";
import { CATALOG, CHECKED, SMALL_ORDER, treatment, TREATMENT_IDS } from "./catalog";

describe("catalog", () => {
  it.each(TREATMENT_IDS)("%s has a source for its price and absorption", (id) => {
    const { source, absorption, fixingsSource } = treatment(id);
    expect(source).toMatch(/^https:\/\//);
    expect(absorption.source).toBe(source);
    expect(absorption.row).not.toBe("");
    if (fixingsSource) expect(fixingsSource).toMatch(/^https:\/\//);
  });

  it.each(TREATMENT_IDS)("%s has sensible numbers and a fire rating", (id) => {
    const { price, pack, absorption, width, height, fireRating } = treatment(id);
    expect(price).toBeGreaterThan(0);
    expect(Number.isInteger(pack) && pack >= 1).toBe(true);
    expect(absorption.values.every((a) => a > 0 && a < 1.3)).toBe(true);
    expect(height).toBeGreaterThanOrEqual(width);
    expect(fireRating).toContain("Class A");
  });

  it("gives a date for the prices, and a source for the small order fee", () => {
    expect(CHECKED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(SMALL_ORDER.source).toBe(CATALOG["felt-1in"].source);
  });
});
