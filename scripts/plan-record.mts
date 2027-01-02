/**
 * Turns a run saved by `npm run plan:live` into the app's recorded run. Gemini's
 * real replies go through today's checks and simulator again, and the steps keep
 * their real times. Gemini is not called.
 *
 *   npm run plan:record -- <saved file>
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { PlanEvent } from "@/plan-events";
import { SAMPLE_CLASSROOM } from "@/sample-rooms";
import { planRoom, TOTAL_MS, type Ask, type TurnReply } from "@/server/plan-room";

type Saved = {
  about: { date: string; budget: number };
  events: { ms: number; event: PlanEvent }[];
  turns: { ms: number; reply: TurnReply | null }[];
};

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run plan:record -- <saved file>");
  process.exit(1);
}
const { about, events, turns } = JSON.parse(readFileSync(file, "utf8")) as Saved;

let clock = 0;
let next = 0;
const ask: Ask = async () => {
  const turn = turns[next++];
  if (turn?.reply) return turn.reply;
  // This turn had no reply in the real run either.
  clock = TOTAL_MS;
  throw new Error("No reply was saved for this turn.");
};

const again: PlanEvent[] = [];
for await (const event of planRoom(SAMPLE_CLASSROOM, about.budget, ask, { now: () => clock })) {
  again.push(event);
}
const kinds = (list: PlanEvent[]) => list.map(({ type }) => type).join();
if (kinds(again) !== kinds(events.map(({ event }) => event))) {
  console.error("The rules have changed too much since this run. Record a new one.");
  process.exit(1);
}
writeFileSync(
  "src/fixtures/recorded-plan.json",
  `${JSON.stringify({ about, events: again.map((event, i) => ({ ms: events[i].ms, event })) })}\n`,
);
console.log(`Saved ${again.length} steps from ${about.date}.`);
