import { describe, expect, it } from "vitest";
import { simulate } from "@/acoustics/simulate";
import type { Room } from "@/room";
import { combine, type RecordingResult } from "./measurement";
import { chooseBands, MatchError, MAX_ADJUSTMENT, predict, type Readings } from "./predict";
import type { Blanket, TestPlan } from "./test-plan";

const room: Room = {
  width: 4,
  length: 6,
  height: 2.6,
  surfaces: {
    front: "painted-brick",
    right: "painted-brick",
    back: "painted-brick",
    left: "painted-brick",
    floor: "concrete",
    ceiling: "concrete",
  },
  openings: [{ kind: "door", wall: "front", left: 1.5, bottom: 0, width: 0.9, height: 2 }],
};
const duvet = (wall: Blanket["wall"], size = 2): Blanket => ({
  name: "Duvet",
  kind: "duvet",
  wall,
  left: 0.5,
  bottom: 0.3,
  width: size,
  height: size,
});
const plan: TestPlan = {
  name: "Made-up room",
  madeUp: true,
  bathroom: false,
  room,
  blankets: [duvet("right"), duvet("back")],
};
const options = { rays: 4000 };
const model = simulate(room, [], options).reverbTimes;
const scaled = (factor: number) => model.map((t) => t * factor) as Readings;

describe("predict", () => {
  it("adds nothing when the model already matches the room", () => {
    for (const { absorptionAdded } of predict(plan, scaled(1), options).bands) {
      expect(Math.abs(absorptionAdded!)).toBeLessThan(0.001);
    }
  });

  it.each([0.6, 1.2])("repeats a bare room measured at %f times the model", (factor) => {
    const bare = scaled(factor);
    const { bands } = predict(plan, bare, options);
    bands.forEach((band, i) => {
      expect(Math.abs(band.bareModelAfterMatching! / bare[i]! - 1)).toBeLessThan(0.01);
      expect(Math.abs(band.absorptionAdded!)).toBeLessThanOrEqual(MAX_ADJUSTMENT);
      expect(Math.sign(band.absorptionAdded!)).toBe(factor < 1 ? 1 : -1);
    });
  });

  it("refuses a room that needs more than a small adjustment", () => {
    expect(() => predict(plan, scaled(0.2), options)).toThrow(MatchError);
    expect(() => predict(plan, scaled(4), options)).toThrow(/does not explain/);
  });

  it("gives a range below the bare time, with the middle halfway", () => {
    const { bare, treated, convincing } = predict(plan, scaled(0.7), options);
    expect(treated.shortest).toBeLessThan(treated.longest);
    expect(treated.longest).toBeLessThan(bare);
    expect(treated.middle).toBeCloseTo((treated.shortest + treated.longest) / 2);
    expect(convincing).toBe(true);
  });

  it("warns when an unchanged room would pass too", () => {
    const small = { ...plan, blankets: [duvet("right", 0.4)] };
    expect(predict(small, scaled(0.7), options).convincing).toBe(false);
  });

  it("leaves a band without a reading out of the match", () => {
    const [, one, two] = scaled(0.8);
    const { bands } = predict(plan, [null, one, two, null], options);
    expect(bands.map((band) => band.counts)).toEqual([false, true, true, false]);
    expect(bands[3].treated).toBeNull();
    expect(bands[1].bareModelAfterMatching! / one!).toBeCloseTo(1, 1);
  });
});

describe("chooseBands", () => {
  const big = { room: { ...room, width: 10, length: 10, height: 4 }, bathroom: false };

  it("counts all three in a large room", () => {
    expect(chooseBands(big, [1.5, 1.5, 1.5, 1]).bands).toEqual([0, 1, 2]);
  });
  it("leaves 500 Hz out of every bathroom", () => {
    expect(chooseBands({ ...big, bathroom: true }, [1.5, 1.5, 1.5, 1]).bands).toEqual([1, 2]);
  });
  it("leaves 500 Hz out of a small room that rings", () => {
    const small = { room: { ...room, width: 2, length: 2.4, height: 2.4 }, bathroom: false };
    expect(chooseBands(small, [0.9, 0.9, 0.9, 1]).bands).toEqual([1, 2]);
  });
  it("needs both 1000 and 2000 Hz", () => {
    expect(() => chooseBands(big, [1.5, 1.5, null, 1])).toThrow(MatchError);
  });
});

it("averages recordings by their number of claps", () => {
  const recording = (time: number | null, claps: number) =>
    ({
      reverbTimes: [time, 1, null, 1],
      claps: [claps, 4, 0, 4],
    }) as RecordingResult;
  expect(combine([recording(1, 4), recording(2, 12)])).toEqual([1.75, 1, null, 1]);
  expect(combine([recording(1, 4), recording(null, 0)])[0]).toBe(1);
});
