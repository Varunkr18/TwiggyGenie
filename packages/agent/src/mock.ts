// A scripted language model (no network): tests, CI and Playwright (GENIE_MOCK=1) never call OpenAI.
// Each model call asks `next` what to do: say some text, or call tools.
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from "@ai-sdk/provider";

export interface MockToolCall {
  toolName: string;
  input: Record<string, unknown>;
}

/** One model step: text, tool calls, or both. */
export interface MockStep {
  text?: string;
  toolCalls?: MockToolCall[];
}

/** What the script sees on each call: the prompt sent to the model and the tools it may use. */
export type MockCall = Pick<LanguageModelV4CallOptions, "prompt" | "tools" | "toolChoice">;

const USAGE: LanguageModelV4Usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

let ids = 0;

function contentOf(step: MockStep): LanguageModelV4Content[] {
  const content: LanguageModelV4Content[] = [];
  if (step.text) content.push({ type: "text", text: step.text });
  for (const c of step.toolCalls ?? []) {
    ids += 1;
    content.push({
      type: "tool-call",
      toolCallId: `mock-call-${ids}`,
      toolName: c.toolName,
      input: JSON.stringify(c.input),
    });
  }
  return content;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A model that follows a script. `next` may be a list of steps (used in order) or a function. With delayMs, each
 * call waits that long before its first part and streams text word by word with small gaps (UI tests).
 */
export function scriptedModel(
  next: MockStep[] | ((call: MockCall) => MockStep),
  delayMs = 0,
): LanguageModelV4 & {
  calls: MockCall[];
} {
  const queue = Array.isArray(next) ? [...next] : undefined;
  const calls: MockCall[] = [];
  const decide = (options: LanguageModelV4CallOptions): MockStep => {
    const call = { prompt: options.prompt, tools: options.tools, toolChoice: options.toolChoice };
    calls.push(call);
    if (queue) return queue.shift() ?? { text: "(script ended)" };
    return (next as (c: MockCall) => MockStep)(call);
  };
  const finish = (step: MockStep) => ({
    unified: step.toolCalls?.length ? ("tool-calls" as const) : ("stop" as const),
    raw: undefined,
  });

  return {
    specificationVersion: "v4",
    provider: "mock",
    modelId: "genie-mock",
    supportedUrls: {},
    calls,
    async doGenerate(options) {
      const step = decide(options);
      if (delayMs) await sleep(delayMs);
      return { content: contentOf(step), finishReason: finish(step), usage: USAGE, warnings: [] };
    },
    async doStream(options) {
      const step = decide(options);
      const parts: LanguageModelV4StreamPart[] = [{ type: "stream-start", warnings: [] }];
      for (const c of contentOf(step)) {
        if (c.type === "text") {
          const id = `mock-text-${(ids += 1)}`;
          parts.push({ type: "text-start", id });
          // Stream word by word so the UI shows text arriving.
          for (const word of c.text.split(/(?<= )/)) parts.push({ type: "text-delta", id, delta: word });
          parts.push({ type: "text-end", id });
        } else parts.push(c as LanguageModelV4StreamPart);
      }
      parts.push({ type: "finish", usage: USAGE, finishReason: finish(step) });
      let i = 0;
      return {
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          async pull(controller) {
            if (delayMs) await sleep(i === 0 ? delayMs : Math.max(1, Math.round(delayMs / 10)));
            const p = parts[i];
            i += 1;
            if (p) controller.enqueue(p);
            else controller.close();
          },
        }),
      };
    },
  };
}
