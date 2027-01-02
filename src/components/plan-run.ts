import { useCallback, useEffect, useReducer, useRef } from "react";
import type { SimResult } from "@/acoustics/simulate";
import { bestOf, type PlanAttempt, type ScoredAttempt } from "@/layout";
import type { PlanEnding, PlanEvent } from "@/plan-events";
import type { Room } from "@/room";

/** One planning run, as the screen shows it. */
export type PlanRun = {
  state: "idle" | "running" | "done";
  budget: number;
  /** Set when this replays a saved run: the day it was recorded. */
  recorded: string | null;
  turn: number;
  bare: SimResult | null;
  baseline: ScoredAttempt | null;
  costToTarget: number | null;
  attempts: PlanAttempt[];
  ending: PlanEnding | null;
  /** Why there is no answer at all, in words for the visitor. */
  problem: string | null;
};

export const IDLE: PlanRun = {
  state: "idle",
  budget: 0,
  recorded: null,
  turn: 0,
  bare: null,
  baseline: null,
  costToTarget: null,
  attempts: [],
  ending: null,
  problem: null,
};

type Action =
  | { type: "begin"; budget: number; recorded: string | null }
  | { type: "event"; event: PlanEvent }
  | { type: "stop"; problem: string | null };

export function reduce(run: PlanRun, action: Action): PlanRun {
  switch (action.type) {
    case "begin":
      return {
        ...IDLE,
        state: "running",
        budget: action.budget,
        recorded: action.recorded,
      };
    case "stop":
      // A late failure must not undo a run that has already ended.
      return run.state === "running"
        ? { ...run, state: "done", problem: action.problem }
        : run;
    case "event": {
      const { event } = action;
      switch (event.type) {
        case "start":
          return { ...run, bare: event.bare };
        case "baseline":
          return { ...run, baseline: event.plan, costToTarget: event.costToTarget };
        case "turn":
          return { ...run, turn: event.turn };
        case "attempt":
          return { ...run, attempts: [...run.attempts, event.attempt] };
        case "done":
          return { ...run, state: "done", ending: event.ending };
      }
    }
  }
}

/** The plan to show: Gemini's best, or the simple rule's if Gemini has none. */
export function planOf(run: PlanRun) {
  const best = bestOf(run.attempts);
  if (best) return { attempt: best, by: "gemini" as const };
  return run.baseline && { attempt: run.baseline, by: "rule" as const };
}

/** Splits a stream into lines, and reads each one as an event. */
export async function* eventsIn(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
): AsyncGenerator<PlanEvent> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      text += value ?? "";
      const lines = text.split("\n");
      text = lines.pop()!;
      for (const line of lines) if (line) yield JSON.parse(line) as PlanEvent;
      if (done) return;
    }
  } finally {
    // Tells the server to stop, if the visitor left in the middle.
    reader.cancel().catch(() => {});
  }
}

const TOO_MANY =
  "You have used all your tries for now. Wait 10 minutes, then try again.";
const LOST = "The connection was lost. Check it, and try again.";
export const NO_GEMINI = "Gemini is not available right now. Try again in a minute.";

async function request(room: Room, budget: number, signal: AbortSignal) {
  const response = await fetch("/api/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ room, budget }),
    signal,
  }).catch(() => {
    throw new Error(LOST);
  });
  // The firewall answers in plain text, before our route runs.
  if (response.status === 429) throw new Error(TOO_MANY);
  if (!response.ok || !response.body) {
    const reply: unknown = await response.json().catch(() => null);
    const error = (reply as { error?: unknown } | null)?.error;
    throw new Error(typeof error === "string" ? error : NO_GEMINI);
  }
  return response.body;
}

/** A replay runs this much faster than the real run did. */
export const REPLAY_SPEED = 5;

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** Starts, replays, and stops planning runs. One runs at a time. */
export function usePlanRun(replayAtOnce: boolean) {
  const [run, dispatch] = useReducer(reduce, IDLE);
  const current = useRef<AbortController | null>(null);

  const follow = useCallback(
    async (
      budget: number,
      recorded: string | null,
      play: (signal: AbortSignal) => AsyncGenerator<PlanEvent>,
    ) => {
      current.current?.abort();
      const control = new AbortController();
      const { signal } = control;
      current.current = control;
      dispatch({ type: "begin", budget, recorded });
      let problem: string | null = LOST;
      try {
        for await (const event of play(signal)) {
          if (signal.aborted) return;
          dispatch({ type: "event", event });
        }
      } catch (error) {
        if (signal.aborted) return;
        // Errors from reading the stream are in the browser's own words.
        if (error instanceof Error && error.constructor === Error) {
          problem = error.message;
        }
      }
      // After `done`, this changes nothing.
      if (!signal.aborted) dispatch({ type: "stop", problem });
    },
    [],
  );

  const start = useCallback(
    (room: Room, budget: number) =>
      follow(budget, null, async function* (signal) {
        yield* eventsIn(await request(room, budget, signal));
      }),
    [follow],
  );

  const replay = useCallback(
    async () => {
      const { about, events } = (await import("@/fixtures/recorded-plan.json"))
        .default as unknown as RecordedRun;
      await follow(about.budget, about.date, async function* (signal) {
        let last = 0;
        for (const { ms, event } of events) {
          await pause((ms - last) / REPLAY_SPEED, signal);
          last = ms;
          yield event;
        }
      });
    },
    [follow],
  );

  const stop = useCallback(() => {
    current.current?.abort();
    dispatch({ type: "stop", problem: null });
  }, []);

  useEffect(() => {
    if (replayAtOnce) void replay();
    return () => current.current?.abort();
  }, [replay, replayAtOnce]);
  return { run, start, replay, stop };
}

/** What `npm run plan:live` saves, without the raw replies. */
export type RecordedRun = {
  about: { date: string; budget: number };
  events: { ms: number; event: PlanEvent }[];
};
