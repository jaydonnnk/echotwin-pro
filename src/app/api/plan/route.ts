import * as z from "zod";
import { MAX_BUDGET, MIN_BUDGET } from "@/layout";
import type { PlanEvent } from "@/plan-events";
import { roomSchema } from "@/room";
import { askGemini } from "@/server/ask-gemini";
import { planRoom } from "@/server/plan-room";

export const maxDuration = 300;

/** A room with 30 openings is about 5 KB. */
const MAX_BODY_BYTES = 20_000;

const requestSchema = z.object({
  room: roomSchema,
  budget: z.number().min(MIN_BUDGET).max(MAX_BUDGET),
});

const fail = (status: number, error: string) =>
  Response.json({ error }, { status });

const encoder = new TextEncoder();
const lineFor = (event: PlanEvent) => encoder.encode(`${JSON.stringify(event)}\n`);

/** Sends each event as soon as it happens, one on each line. */
function streamOf(events: AsyncGenerator<PlanEvent>, onCancel: () => void) {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await events.next();
        if (next.done) controller.close();
        else controller.enqueue(lineFor(next.value));
      } catch (error) {
        console.error("Planning failed", error);
        controller.enqueue(lineFor({ type: "done", ending: "unavailable" }));
        controller.close();
      }
    },
    cancel: onCancel,
  });
}

export async function POST(request: Request) {
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return fail(413, "This room has too much in it.");
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return fail(400, "The room did not arrive in one piece. Try again.");
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) return fail(400, "Check the room and the budget, and try again.");

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY is not set");
    return fail(503, "Gemini is not available right now.");
  }

  const { room, budget } = parsed.data;
  // Stops paying for Gemini once the visitor leaves.
  const left = new AbortController();
  const signal = AbortSignal.any([request.signal, left.signal]);
  const events = planRoom(room, budget, askGemini(apiKey, signal), { signal });
  return new Response(streamOf(events, () => left.abort()), {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
