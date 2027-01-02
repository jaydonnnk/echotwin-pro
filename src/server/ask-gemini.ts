import { GoogleGenAI } from "@google/genai";
import { TOOL, type Ask, type ToolCall, type TurnInput } from "@/server/plan-room";

type Model = { model: string; thinking_level: "minimal" | "low" };
/**
 * In order of preference. On January 2, a first turn on helium took 11 to 61 s at
 * "minimal", and did not finish in 120 s at "low". Flash refuses "minimal", and
 * took 7 s at "low".
 */
const MODELS: Model[] = [
  { model: "gemini-helium", thinking_level: "minimal" },
  { model: "gemini-3.8-flash", thinking_level: "low" },
];

/** Waits before each new try. Failed calls still count against the quota. */
const RETRY_WAITS_MS = [1000, 3000];
/**
 * A request can hang, as one on flash did for 100 s on January 2. This leaves the
 * other model about half of the loop's time. The slowest good turn took 61 s.
 */
const MAX_TRY_MS = 65_000;
/** No new try starts with less time than this left. */
const MIN_TRY_MS = 10_000;

const statusOf = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
};

/** Limits, outages, and timeouts, which have no status, can pass. */
const isWorthRetrying = (status: number | undefined) =>
  status === undefined || status === 429 || status >= 500;

/** How long Google asks us to stay away from this model. A daily limit says hours. */
function retryAfterMs(error: unknown) {
  const headers = (error as { headers?: unknown } | null)?.headers;
  const seconds = headers instanceof Headers ? Number(headers.get("retry-after")) : 0;
  return seconds > 0 ? seconds * 1000 : 0;
}

const contentOf = (input: TurnInput) =>
  "prompt" in input
    ? { input: input.prompt }
    : {
        previous_interaction_id: input.previous,
        input: input.results.map(({ call, text }) => ({
          type: "function_result" as const,
          name: call.name,
          call_id: call.id,
          result: [{ type: "text" as const, text }],
        })),
      };

/**
 * One conversation with Gemini. Every turn continues the one before it. A model
 * that fails hands the conversation to the other one, which then keeps it.
 */
export function askGemini(apiKey: string, signal?: AbortSignal): Ask {
  const client = new GoogleGenAI({ apiKey });
  let usable = MODELS;
  return async (input, timeout) => {
    const deadline = Date.now() + timeout;
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      const [{ model, thinking_level }, ...others] = usable;
      try {
        const interaction = await client.interactions.create(
          {
            model,
            ...contentOf(input),
            // Tools are not stored with the conversation, so send them each time.
            tools: [TOOL],
            generation_config: { thinking_level },
          },
          {
            timeout: Math.min(deadline - started, MAX_TRY_MS),
            maxRetries: 0,
            signal,
          },
        );
        const calls = (interaction.steps ?? []).flatMap((step): ToolCall[] =>
          step.type === "function_call"
            ? [{ id: step.id, name: step.name, arguments: step.arguments }]
            : [],
        );
        console.log(
          JSON.stringify({
            event: "plan_turn",
            model,
            ms: Date.now() - started,
            calls: calls.length,
            inputTokens: interaction.usage?.total_input_tokens,
            outputTokens: interaction.usage?.total_output_tokens,
            thoughtTokens: interaction.usage?.total_thought_tokens,
          }),
        );
        return { id: interaction.id, calls };
      } catch (error) {
        const status = statusOf(error);
        const retryAfter = retryAfterMs(error);
        console.error(
          JSON.stringify({
            event: "plan_try_failed",
            model,
            status,
            retryAfter: retryAfter || undefined,
            ms: Date.now() - started,
          }),
        );
        const wait = RETRY_WAITS_MS[attempt];
        const left = deadline - Date.now() - (wait ?? 0);
        // A model that is over its limit for longer than this is no use again.
        const next = retryAfter > left - MIN_TRY_MS ? others : [...others, usable[0]];
        if (
          signal?.aborted ||
          wait === undefined ||
          !isWorthRetrying(status) ||
          left < MIN_TRY_MS ||
          next.length === 0
        ) {
          throw error;
        }
        usable = next;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  };
}
