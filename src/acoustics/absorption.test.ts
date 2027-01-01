import { expect, it } from "vitest";
import { AIR_ABSORPTION, MATERIAL_ABSORPTION, OPENING_ABSORPTION } from "./absorption";

it("gives every absorption value a source and a believable size", () => {
  const entries = [
    ...Object.values(MATERIAL_ABSORPTION),
    ...Object.values(OPENING_ABSORPTION).filter((entry) => entry !== null),
  ];
  for (const { values, row, source } of entries) {
    expect(source).toMatch(/^https:\/\//);
    expect(row).not.toBe("");
    for (const value of values) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(1);
    }
  }
  expect(AIR_ABSORPTION.source).toMatch(/^https:\/\//);
});
