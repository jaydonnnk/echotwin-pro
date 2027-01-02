import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askGemini } from "./ask-gemini";

const create = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    interactions = { create };
  },
}));

const HELIUM = "gemini-helium";
const FLASH = "gemini-3.8-flash";
const answer = (id = "turn-1") => ({
  id,
  steps: [
    { type: "thought" },
    { type: "function_call", id: "c1", name: "simulate_layouts", arguments: {} },
  ],
});
const failure = (status?: number, retryAfter?: number) =>
  Object.assign(new Error("failed"), {
    status,
    headers: new Headers(retryAfter ? { "retry-after": String(retryAfter) } : {}),
  });
const modelsAsked = () => create.mock.calls.map(([body]) => body.model);
const first = { prompt: "Plan this room." };
const second = {
  previous: "turn-1",
  results: [{ call: { id: "c1", name: "simulate_layouts", arguments: {} }, text: "{}" }],
};

/** Waits out the pauses between tries, and gives the reply or the error. */
async function settle<T>(reply: Promise<T>) {
  const settled = reply.catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return settled;
}

beforeEach(() => {
  create.mockReset();
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("askGemini", () => {
  it("asks the first model, and returns its tool calls", async () => {
    create.mockResolvedValue(answer());
    const reply = await settle(askGemini("key")(first, 120_000));
    expect(reply).toEqual({
      id: "turn-1",
      calls: [{ id: "c1", name: "simulate_layouts", arguments: {} }],
    });
    expect(create.mock.calls[0]![0]).toMatchObject({
      model: HELIUM,
      input: first.prompt,
      generation_config: { thinking_level: "minimal" },
    });
    expect(create.mock.calls[0]![1]).toMatchObject({ maxRetries: 0 });
  });

  it("gives the conversation to the other model when one is busy, and keeps it there", async () => {
    const ask = askGemini("key");
    create.mockResolvedValueOnce(answer());
    await settle(ask(first, 120_000));
    create
      .mockRejectedValueOnce(failure(503))
      .mockResolvedValueOnce(answer("turn-2"))
      .mockResolvedValueOnce(answer("turn-3"));
    await settle(ask(second, 100_000));
    await settle(ask({ ...second, previous: "turn-2" }, 80_000));
    expect(modelsAsked()).toEqual([HELIUM, HELIUM, FLASH, FLASH]);
    expect(create.mock.calls[2]![0]).toMatchObject({
      previous_interaction_id: "turn-1",
      input: [{ type: "function_result", call_id: "c1" }],
      generation_config: { thinking_level: "low" },
    });
  });

  it("goes back to the first model when both were only busy", async () => {
    create
      .mockRejectedValueOnce(failure(503))
      .mockRejectedValueOnce(failure(429, 2))
      .mockResolvedValueOnce(answer());
    await settle(askGemini("key")(first, 120_000));
    expect(modelsAsked()).toEqual([HELIUM, FLASH, HELIUM]);
  });

  it("does not ask a model again once it is over its daily limit", async () => {
    create
      .mockRejectedValueOnce(failure(429, 1128))
      .mockRejectedValueOnce(failure(503))
      .mockResolvedValueOnce(answer());
    await settle(askGemini("key")(first, 120_000));
    expect(modelsAsked()).toEqual([HELIUM, FLASH, FLASH]);
  });

  it("gives up at once when both models are over their daily limit", async () => {
    create.mockRejectedValue(failure(429, 1128));
    const error = await settle(askGemini("key")(first, 120_000));
    expect(error).toMatchObject({ status: 429 });
    expect(modelsAsked()).toEqual([HELIUM, FLASH]);
  });

  it("gives up after three tries", async () => {
    create.mockRejectedValue(failure(503));
    expect(await settle(askGemini("key")(first, 120_000))).toMatchObject({ status: 503 });
    expect(create).toHaveBeenCalledTimes(3);
  });

  it("gives the other model a turn when a request hangs", async () => {
    create
      .mockImplementationOnce(async (_, { timeout }) => {
        vi.advanceTimersByTime(timeout);
        throw failure();
      })
      .mockResolvedValueOnce(answer());
    await settle(askGemini("key")(first, 120_000));
    expect(modelsAsked()).toEqual([HELIUM, FLASH]);
    expect(create.mock.calls[1]![1].timeout).toBeGreaterThan(50_000);
  });

  it("does not repeat a request that Google calls wrong", async () => {
    create.mockRejectedValue(failure(400));
    await settle(askGemini("key")(first, 120_000));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("does not start a try without enough time to finish it", async () => {
    create.mockRejectedValue(failure(503));
    await settle(askGemini("key")(first, 10_500));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("does not try again once the visitor has left", async () => {
    const left = new AbortController();
    create.mockImplementation(async () => {
      left.abort();
      throw failure(503);
    });
    await settle(askGemini("key", left.signal)(first, 120_000));
    expect(create).toHaveBeenCalledTimes(1);
  });
});
