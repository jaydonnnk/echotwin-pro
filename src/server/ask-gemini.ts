import { GoogleGenAI } from "@google/genai";
import { TOOL, type Ask, type ToolCall, type TurnInput } from "@/server/plan-room";

type Model = { model: string; thinking_level: "minimal" | "low" };
/**
 * On January 2, a first turn took 30 s at "minimal", and did not finish in 120 s
 * at "low". The fallback refuses "minimal".
 */
const FIRST_CHOICE: Model = { model: "gemini-helium", thinking_level: "minimal" };
const FALLBACK: Model = { model: "gemini-3.8-flash", thinking_level: "low" };

/** Waits before each new try. Failed calls still count against the quota. */
const RETRY_WAITS_MS = [1000, 3000];
/** No new try starts with less time than this left. */
const MIN_TRY_MS = 10_000;

const statusOf = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
};

/** Limits and outages can pass. A timeout has used up the time for another try. */
const isWorthRetrying = (status: number | undefined) =>
  status !== undefined && (status === 429 || status >= 500);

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

/** One conversation with Gemini. Every turn continues the one before it. */
export function askGemini(apiKey: string, signal?: AbortSignal): Ask {
  const client = new GoogleGenAI({ apiKey });
  // A conversation stays with the model that answered its first turn.
  let { model, thinking_level } = FIRST_CHOICE;
  return async (input, timeout) => {
    const deadline = Date.now() + timeout;
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      try {
        const interaction = await client.interactions.create(
          {
            model,
            ...contentOf(input),
            // Tools are not stored with the conversation, so send them each time.
            tools: [TOOL],
            generation_config: { thinking_level },
          },
          { timeout: deadline - started, maxRetries: 0, signal },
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
        const wait = RETRY_WAITS_MS[attempt];
        console.error(
          JSON.stringify({
            event: "plan_try_failed",
            model,
            status,
            ms: Date.now() - started,
          }),
        );
        if (
          signal?.aborted ||
          wait === undefined ||
          !isWorthRetrying(status) ||
          deadline - Date.now() - wait < MIN_TRY_MS
        ) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, wait));
        // The last try of a new conversation goes to the other model.
        const isLast = attempt === RETRY_WAITS_MS.length - 1;
        if ("prompt" in input && isLast) ({ model, thinking_level } = FALLBACK);
      }
    }
  };
}
