/**
 * Runs the planning loop on the sample classroom with the real Gemini, and saves
 * everything it sent and received, so that the run can be replayed for free.
 * One run makes up to five Gemini calls, so it is not part of the automatic tests.
 *
 *   npm run plan:live -- <budget in dollars> <file to save>
 */
import { writeFileSync } from "node:fs";
import { bestOf, type PlanAttempt } from "@/layout";
import type { PlanEvent } from "@/plan-events";
import { SAMPLE_CLASSROOM } from "@/sample-rooms";
import { askGemini } from "@/server/ask-gemini";
import { planRoom, type Ask } from "@/server/plan-room";

const apiKey = process.env.GEMINI_API_KEY;
const budget = Number(process.argv[2]);
const file = process.argv[3];
if (!apiKey || !(budget > 0) || !file) {
  console.error("Usage: npm run plan:live -- <budget in dollars> <file to save>");
  process.exit(1);
}

const started = performance.now();
const elapsed = () => Math.round(performance.now() - started);
const turns: object[] = [];
const events: { ms: number; event: PlanEvent }[] = [];

const gemini = askGemini(apiKey);
const ask: Ask = async (input, timeout) => {
  const turn = { ms: elapsed(), input, reply: null as unknown };
  turns.push(turn);
  turn.reply = await gemini(input, timeout);
  return turn.reply as Awaited<ReturnType<Ask>>;
};

for await (const event of planRoom(SAMPLE_CLASSROOM, budget, ask)) {
  const ms = elapsed();
  events.push({ ms, event });
  const at = `${(ms / 1000).toFixed(1).padStart(6)} s`;
  if (event.type === "attempt") {
    const { idea, cost, result, problems, placements } = event.attempt;
    const score = result
      ? `${result.reverbTime.toFixed(3)} s`
      : `REFUSED ${problems.map(({ message }) => message).join(" ")}`;
    console.log(`${at}  ${placements.length} panels  $${cost}  ${score}  ${idea}`);
  } else if (event.type === "baseline") {
    const { plan, costToTarget } = event;
    console.log(
      `${at}  simple rule: $${plan?.cost}, ${plan?.result.reverbTime.toFixed(3)} s, target for $${costToTarget}`,
    );
  } else {
    console.log(`${at}  ${event.type} ${"turn" in event ? event.turn : ""}${"ending" in event ? event.ending : ""}`);
  }
}

const attempts = events.flatMap(({ event }): PlanAttempt[] =>
  event.type === "attempt" ? [event.attempt] : [],
);
const best = bestOf(attempts);
console.log(best ? `BEST $${best.cost}, ${best.result.reverbTime.toFixed(3)} s` : "NO VALID LAYOUT");
const about = { date: new Date().toISOString().slice(0, 10), budget };
writeFileSync(file, JSON.stringify({ about, events, turns }, null, 1));
