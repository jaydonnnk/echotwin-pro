import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MIN_CLAPS } from "@/acoustics/claps";
import { ClapTool, compare } from "./ClapTool";
import { CLAPS, TOTAL_SECONDS, cueAt, encodeWav, microphoneProblem } from "./ClapTool.audio";
import { BLANK_ROOM } from "./room-form";

describe("recording cues", () => {
  it("gives time to step back, then quiet, then a clap and a wait", () => {
    expect(cueAt(0)).toEqual({ kind: "ready", secondsLeft: 5 });
    expect(cueAt(4.9)).toEqual({ kind: "ready", secondsLeft: 1 });
    expect(cueAt(5.5)).toEqual({ kind: "quiet" });
    expect(cueAt(6)).toEqual({ kind: "clap", number: 1 });
    expect(cueAt(7.5)).toEqual({ kind: "wait", number: 1 });
    expect(cueAt(9.5)).toEqual({ kind: "clap", number: 2 });
  });

  it("asks for more claps than the analysis needs, and ends on a wait", () => {
    expect(CLAPS).toBeGreaterThan(MIN_CLAPS);
    expect(cueAt(TOTAL_SECONDS - 0.1)).toEqual({ kind: "wait", number: CLAPS });
  });
});

it("saves a WAV file that holds the same sound", () => {
  const view = new DataView(
    encodeWav({ samples: Float32Array.of(0, 0.5, -1, 1.5), sampleRate: 44_100 }),
  );
  expect(view.byteLength).toBe(44 + 8);
  expect(view.getUint32(24, true)).toBe(44_100);
  const saved = [0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true));
  expect(saved).toEqual([0, 16384, -32767, 32767]);
});

it("explains a blocked microphone and offers a file instead", () => {
  const blocked = new DOMException("denied", "NotAllowedError");
  expect(microphoneProblem(blocked)).toMatch(/blocked.*choose a recording/);
  expect(microphoneProblem("anything else")).toMatch(/choose that file/);
});

it("says which number is longer", () => {
  expect(compare(1.2, 1)).toContain("20% longer");
  expect(compare(0.9, 1)).toContain("10% shorter");
  expect(compare(1.001, 1)).toContain("matches");
  expect(compare(1.2, 1)).toContain("Some gap is normal");
  expect(compare(3, 1)).toContain("check the size and materials");
});

it("says it is for the user's own room, and claims no compliance", () => {
  const html = renderToStaticMarkup(<ClapTool room={BLANK_ROOM} />);
  expect(html).toContain("your own room only");
  expect(html).not.toMatch(/ANSI|S12\.60|complian|certif|ADHD|hearing loss/i);
});
