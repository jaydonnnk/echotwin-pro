import { describe, expect, it } from "vitest";
import recorded from "@/fixtures/recorded-plan.json";
import { MAX_PANELS, type PlanAttempt, type ScoredAttempt } from "@/layout";
import type { PlanEvent } from "@/plan-events";
import { eventsIn, IDLE, planOf, reduce, type PlanRun, type RecordedRun } from "./plan-run";

const scored = (reverbTime: number, cost: number): ScoredAttempt => ({
  idea: "Try this.",
  placements: [],
  cost,
  result: { reverbTime, reverbTimes: [1, 1, 1, 1], sti: 0.5 },
});
const begin = { type: "begin", budget: 1000, recorded: null } as const;
const play = (events: PlanEvent[], from: PlanRun = reduce(IDLE, begin)) =>
  events.reduce((run, event) => reduce(run, { type: "event", event }), from);

const streamOf = (...chunks: string[]) =>
  new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      const encoder = new TextEncoder();
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      controller.close();
    },
  });
const readAll = async (...chunks: string[]) => {
  const events: PlanEvent[] = [];
  for await (const event of eventsIn(streamOf(...chunks))) events.push(event);
  return events;
};

describe("eventsIn", () => {
  it("reads events that are split between chunks, or share one", async () => {
    const events = await readAll(
      '{"type":"turn","turn":1}\n{"type":"tu',
      'rn","turn":2}\n',
      '{"type":"done","ending":"finished"}\n',
    );
    expect(events).toEqual([
      { type: "turn", turn: 1 },
      { type: "turn", turn: 2 },
      { type: "done", ending: "finished" },
    ]);
  });

  it("ignores a last line that was cut off", async () => {
    expect(await readAll('{"type":"turn","turn":1}\n{"type":"do')).toHaveLength(1);
  });
});

describe("a planning run", () => {
  const refused: PlanAttempt = {
    idea: "",
    placements: [],
    cost: 1,
    problems: [{ message: "No.", detail: "No." }],
  };

  it("shows Gemini's best layout, and not one that was refused", () => {
    const best = scored(0.7, 900);
    const run = play([
      { type: "baseline", plan: scored(0.5, 100), costToTarget: 100 },
      { type: "attempt", attempt: refused },
      { type: "attempt", attempt: scored(0.9, 800) },
      { type: "attempt", attempt: best },
      { type: "done", ending: "finished" },
    ]);
    expect(run.state).toBe("done");
    expect(planOf(run)).toEqual({ attempt: best, by: "gemini" });
  });

  it("falls back to the simple rule, and says that it did", () => {
    const rule = scored(0.8, 700);
    const run = play([
      { type: "baseline", plan: rule, costToTarget: null },
      { type: "attempt", attempt: refused },
      { type: "done", ending: "unavailable" },
    ]);
    expect(planOf(run)).toEqual({ attempt: rule, by: "rule" });
  });

  it("keeps what it has when the connection is lost, but not after it ended", () => {
    const running = play([{ type: "attempt", attempt: scored(0.9, 800) }]);
    const lost = reduce(running, { type: "stop", problem: "Lost." });
    expect(lost).toMatchObject({ state: "done", problem: "Lost." });
    expect(lost.attempts).toHaveLength(1);

    const ended = play([{ type: "done", ending: "finished" }]);
    expect(reduce(ended, { type: "stop", problem: "Lost." }).problem).toBeNull();
  });
});

describe("the recorded run", () => {
  const { about, events } = recorded as unknown as RecordedRun;
  const run = play(
    events.map(({ event }) => event),
    reduce(IDLE, { type: "begin", budget: about.budget, recorded: about.date }),
  );

  it("is a whole run with a plan from Gemini, in order", () => {
    expect(events[0].event.type).toBe("start");
    expect(run.state).toBe("done");
    expect(planOf(run)?.by).toBe("gemini");
    expect(events.every(({ ms }, i) => i === 0 || ms >= events[i - 1].ms)).toBe(true);
  });

  it("stays within its budget", () => {
    const { attempt } = planOf(run)!;
    expect(attempt.cost).toBeLessThanOrEqual(about.budget);
    expect(attempt.placements.length).toBeLessThanOrEqual(MAX_PANELS);
  });
});
