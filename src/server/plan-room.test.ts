import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bestOf, type Group, type Layout, type PlanAttempt } from "@/layout";
import type { PlanEvent } from "@/plan-events";
import { SAMPLE_CLASSROOM as room } from "@/sample-rooms";
import {
  LAYOUTS_PER_TURN,
  MAX_TURNS,
  planRoom,
  promptFor,
  TOOL,
  TOTAL_MS,
  type Ask,
  type TurnInput,
} from "./plan-room";

const good: Group = {
  treatment: "polyester-1in",
  surface: "back",
  left: 0,
  bottom: 0,
  columns: 4,
  rows: 1,
  gap: 0,
  turned: false,
};
const layout = (...groups: Group[]): Layout => ({ idea: "Try this.", groups });
const call = (args: unknown, name = TOOL.name) => ({ id: "c1", name, arguments: args });
const tries = (...layouts: Layout[]) => [call({ layouts })];

/** A Gemini that gives these replies in order, and remembers what it was sent. */
function scripted(replies: (ReturnType<typeof call>[] | Error)[]) {
  const sent: TurnInput[] = [];
  const ask: Ask = async (input) => {
    sent.push(input);
    const reply = replies[sent.length - 1];
    if (!reply) throw new Error("Asked too often");
    if (reply instanceof Error) throw reply;
    return { id: `turn-${sent.length}`, calls: reply };
  };
  return { ask, sent };
}

async function run(ask: Ask, budget = 2000, options = {}) {
  const events: PlanEvent[] = [];
  for await (const event of planRoom(room, budget, ask, options)) events.push(event);
  const attempts = events.flatMap((event): PlanAttempt[] =>
    event.type === "attempt" ? [event.attempt] : [],
  );
  const last = events[events.length - 1];
  return { events, attempts, ending: last.type === "done" ? last.ending : null };
}

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("planRoom", () => {
  it("scores a good layout, and sends the score back to Gemini", async () => {
    const { ask, sent } = scripted([tries(layout(good)), []]);
    const { events, attempts, ending } = await run(ask);
    expect(events.map(({ type }) => type)).toEqual([
      "start", "baseline", "turn", "attempt", "turn", "done",
    ]);
    expect(ending).toBe("finished");
    expect(attempts[0].result!.reverbTime).toBeLessThan(2.3);
    const reply = sent[1] as Extract<TurnInput, { previous: string }>;
    expect(reply.previous).toBe("turn-1");
    expect(JSON.parse(reply.results[0].text)).toMatchObject({
      layouts: [{ cost: 247.96, reachesTarget: false }],
      callsLeft: MAX_TURNS - 1,
    });
  });

  it("tells Gemini what is wrong with a layout, and never scores it", async () => {
    const overWhiteboard = { ...good, surface: "front" as const, left: 3, bottom: 1 };
    const { ask, sent } = scripted([tries(layout(overWhiteboard)), []]);
    const { attempts } = await run(ask);
    expect(attempts[0].result).toBeUndefined();
    expect(attempts[0].problems![0].message).toContain("Whiteboard");
    const reply = sent[1] as Extract<TurnInput, { previous: string }>;
    expect(reply.results[0].text).toContain("refused");
    expect(reply.results[0].text).toContain("Whiteboard");
  });

  it("answers bad calls with an error instead of crashing", async () => {
    const { ask, sent } = scripted([
      [call({ layouts: "none" }), call(null), call({ layouts: [] }, "other_tool")],
      [call({ layouts: [{ idea: "x", groups: [{ ...good, surface: "roof" }] }] })],
      [],
    ]);
    const { attempts, ending } = await run(ask);
    expect(attempts).toEqual([]);
    expect(ending).toBe("finished");
    expect((sent[1] as Extract<TurnInput, { previous: string }>).results).toHaveLength(3);
  });

  it("scores only a few layouts a turn, and stops after the last turn", async () => {
    const four = tries(layout(good), layout(good), layout(good), layout(good));
    const { ask, sent } = scripted(Array.from({ length: 9 }, () => four));
    const { attempts } = await run(ask);
    expect(sent).toHaveLength(MAX_TURNS);
    expect(attempts).toHaveLength(MAX_TURNS * LAYOUTS_PER_TURN);
  });

  it("stops at its time limit and keeps the best layout so far", async () => {
    let clock = 0;
    const timeouts: number[] = [];
    const ask: Ask = async (_, timeout) => {
      timeouts.push(timeout);
      clock += 50_000;
      if (timeout < 50_000) throw new Error("timed out");
      return { id: "x", calls: tries(layout(good)) };
    };
    const { attempts, ending } = await run(ask, 2000, { now: () => clock });
    expect(timeouts).toEqual([TOTAL_MS, 70_000, 20_000]);
    expect(ending).toBe("out-of-time");
    expect(bestOf(attempts)!.cost).toBe(247.96);
  });

  it("starts no turn that has too little time to finish", async () => {
    let clock = 0;
    const ask: Ask = async () => {
      clock += 110_000;
      return { id: "x", calls: tries(layout(good)) };
    };
    const { attempts, ending } = await run(ask, 2000, { now: () => clock });
    expect(attempts).toHaveLength(1);
    expect(ending).toBe("out-of-time");
  });

  it("keeps earlier attempts when Gemini fails, and still gives the simple rule", async () => {
    const later = await run(scripted([tries(layout(good)), new Error("503")]).ask);
    expect(later.ending).toBe("unavailable");
    expect(later.attempts).toHaveLength(1);

    const atOnce = await run(scripted([new Error("503")]).ask);
    expect(atOnce.ending).toBe("unavailable");
    expect(atOnce.events[1]).toMatchObject({
      type: "baseline",
      plan: { cost: expect.any(Number) },
    });
  });

  it("stops asking when the visitor leaves", async () => {
    const leave = new AbortController();
    let asked = 0;
    const ask: Ask = async () => {
      asked++;
      leave.abort();
      return { id: "x", calls: tries(layout(good)) };
    };
    await run(ask, 2000, { signal: leave.signal });
    expect(asked).toBe(1);
  });
});

describe("promptFor", () => {
  const bare = { reverbTime: 2.37, reverbTimes: [2.6, 2.6, 1.9, 1.6], sti: 0.4 } as const;

  it("gives the budget, the areas to keep clear, and every price", () => {
    const prompt = promptFor(room, 2000, bare);
    for (const text of ["$2000", "Whiteboard", "Notice board", "61.99", "$165", "2.37 s"]) {
      expect(prompt).toContain(text);
    }
  });

  it("makes no compliance or medical claim", () => {
    expect(promptFor(room, 2000, bare)).not.toMatch(/ANSI|complian|ADHD|hearing/i);
  });
});
