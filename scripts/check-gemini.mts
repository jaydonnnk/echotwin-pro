/**
 * Live check that the Interactions API can call a tool, read its result, and answer.
 * Makes two real Gemini calls per model, so it is not part of the automatic tests.
 *
 *   npm run check:gemini
 *   npm run check:gemini -- gemini-3.8-flash
 */
import { GoogleGenAI } from "@google/genai";

const DEFAULT_MODELS = ["gemini-helium", "gemini-3.8-flash"];

/** The SDK retries 4 times by default, and failed calls still count against quota. */
const NO_RETRIES = { maxRetries: 0 };

const TOOL = {
  type: "function" as const,
  name: "measure_test_room",
  description: "Returns the reverb time, in seconds, of a named test room.",
  parameters: {
    type: "object",
    properties: {
      room: { type: "string", description: "Name of the test room." },
    },
    required: ["room"],
  },
};

async function check(client: GoogleGenAI, model: string): Promise<string> {
  // A random value, so a correct answer can only come from the tool result.
  const seconds = (1 + Math.random() * 8).toFixed(3);
  const started = performance.now();

  const first = await client.interactions.create({
    model,
    input: "What is the reverb time of the test room named Cedar? Use the tool.",
    tools: [TOOL],
  }, NO_RETRIES);
  const call = first.steps?.find((step) => step.type === "function_call");
  if (!call) throw new Error(`no tool call, status ${first.status}`);
  if (call.name !== TOOL.name || !/cedar/i.test(String(call.arguments?.room))) {
    throw new Error(
      `wrong tool call: ${call.name}(${JSON.stringify(call.arguments)})`,
    );
  }

  const second = await client.interactions.create({
    model,
    previous_interaction_id: first.id,
    // Tool declarations are not stored with the interaction, so send them again.
    tools: [TOOL],
    input: [
      {
        type: "function_result",
        name: call.name,
        call_id: call.id,
        result: [{ type: "text", text: JSON.stringify({ seconds }) }],
      },
    ],
  }, NO_RETRIES);
  const answer = second.output_text ?? "";
  if (!answer.includes(seconds)) {
    throw new Error(`answer does not use the tool result ${seconds}: "${answer}"`);
  }

  const elapsed = ((performance.now() - started) / 1000).toFixed(1);
  const tokens =
    (first.usage?.total_tokens ?? 0) + (second.usage?.total_tokens ?? 0);
  return [
    `PASS ${model} (served by ${second.model ?? "unknown"}), ${elapsed} s, ${tokens} tokens`,
    `  called   ${call.name}(${JSON.stringify(call.arguments)}), status ${first.status}`,
    `  returned ${seconds}`,
    `  answered "${answer.trim()}"`,
  ].join("\n");
}

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error("GEMINI_API_KEY is not set. Add it to .env.local.");
  process.exit(1);
}

const client = new GoogleGenAI({ apiKey });
const requested = process.argv.slice(2);
const models = requested.length > 0 ? requested : DEFAULT_MODELS;

const results = await Promise.allSettled(
  models.map((model) => check(client, model)),
);
results.forEach((result, i) => {
  if (result.status === "fulfilled") {
    console.log(result.value);
  } else {
    const { reason } = result;
    console.error(
      `FAIL ${models[i]}: ${reason instanceof Error ? reason.message : String(reason)}`,
    );
    process.exitCode = 1;
  }
});
