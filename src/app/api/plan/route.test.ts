import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanEvent } from "@/plan-events";
import { SAMPLE_CLASSROOM as room } from "@/sample-rooms";

const asked = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock("@/server/ask-gemini", () => ({ askGemini: () => asked.ask }));

const { POST } = await import("./route");

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/plan", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-value");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  asked.ask.mockReset();
});

describe("POST /api/plan", () => {
  it.each([
    ["broken JSON", "{", 400],
    ["no room", { budget: 1000 }, 400],
    ["a budget below the limit", { room, budget: 1 }, 400],
    ["a budget above the limit", { room, budget: 1e9 }, 400],
    ["a room that is out of range", { room: { ...room, width: 500 }, budget: 1000 }, 400],
    ["far too much data", "x".repeat(30_000), 413],
  ])("refuses %s before calling Gemini", async (_, body, status) => {
    const response = await post(body);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: expect.any(String) });
    expect(asked.ask).not.toHaveBeenCalled();
  });

  it("says so when there is no key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    expect((await post({ room, budget: 1000 })).status).toBe(503);
  });

  it("streams one event on each line, and ends well when Gemini fails", async () => {
    asked.ask.mockRejectedValue(new Error("503"));
    const response = await post({ room, budget: 1000 });
    expect(response.status).toBe(200);
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as PlanEvent);
    expect(events.map(({ type }) => type)).toEqual(["start", "baseline", "turn", "done"]);
    expect(events.at(-1)).toEqual({ type: "done", ending: "unavailable" });
  });
});
