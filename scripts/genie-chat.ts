/**
 * Chat with Genie in the terminal, with the REAL model (GENIE_MODEL), against a LOCAL API on the TEST database.
 * Start the API first:  node apps/web/e2e/start-api.mjs   (port 4100, TEST_DATABASE_URL)
 *
 *   pnpm exec tsx scripts/genie-chat.ts                → prints the cost estimate, runs nothing
 *   pnpm exec tsx scripts/genie-chat.ts --yes [--city=Bengaluru] [--diet=veg] [--allergens=peanut,dairy]
 *        [--budget=500] [--max-turns=20] [--model=<id>]
 *
 * Streams each reply word by word and prints every tool call (code, ms), then the turn's tokens, time to first
 * word, total ms and cost, plus the running total. Type /quit to stop. Never prints secrets.
 */
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import type { ModelMessage } from "ai";
import {
  closeAllMcpClients,
  createGenie,
  createModel,
  DEFAULT_LIMITS,
  friendlyError,
  modelId,
  pricesFor,
} from "../packages/agent/src/index.ts";

process.loadEnvFile(resolve(import.meta.dirname, "../.env"));
const API = process.env.SANITY_API ?? "http://localhost:4100";

const args = process.argv.slice(2);
const arg = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

/** Rough cost of one turn: ~3 model steps of ~5k input and ~300 output tokens (worst case: maxSteps). */
function turnEstimate(prices: ReturnType<typeof pricesFor>, steps: number) {
  return (steps * 5000 * prices.inPerM + steps * 300 * prices.outPerM) / 1e6;
}

async function main() {
  const model = arg("model") ?? modelId(process.env, "genie");
  const prices = pricesFor(process.env, "genie");
  const maxTurns = Number(arg("max-turns") ?? 20);
  const typical = turnEstimate(prices, 3);
  const worst = turnEstimate(prices, DEFAULT_LIMITS.maxSteps);
  console.log(
    `Estimate on ${model}: ~$${typical.toFixed(4)} per turn (worst ~$${worst.toFixed(4)}); ` +
      `at most ${maxTurns} turns → at most ~$${(worst * maxTurns).toFixed(4)} (prices from env).`,
  );
  if (!args.includes("--yes")) {
    console.log("Nothing run. Add --yes to chat.");
    return;
  }

  const profile = {
    city: arg("city") ?? "Bengaluru",
    diet: arg("diet") ?? "veg",
    allergens: arg("allergens")?.split(",").filter(Boolean) ?? ["peanut"],
    budget: Number(arg("budget") ?? 500),
  };
  const res = await fetch(`${API}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`eval token failed: ${res.status} (is the API running on ${API}?)`);
  const { token } = (await res.json()) as { token: string };
  console.log(`New test user: ${profile.city}, ${profile.diet}, allergies ${profile.allergens.join(", ") || "none"}, budget ₹${profile.budget}.`);
  console.log("Type a message. /quit to stop.\n");

  const genie = createGenie({
    mcpUrl: `${API}/mcp`,
    token,
    model: createModel(process.env, "genie", model),
    prices,
    onToolEnd: (r) =>
      console.log(`\n  ⚙ ${r.name} ${JSON.stringify(r.input)} → ${r.code}${r.blocked ? " (blocked by gate)" : ""} · ${r.ms} ms`),
  });

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const messages: ModelMessage[] = [];
  let spent = 0;
  try {
    for (let turn = 1; turn <= maxTurns; turn += 1) {
      const text = (await rl.question("you › ")).trim();
      if (!text) {
        turn -= 1;
        continue;
      }
      if (text === "/quit") break;
      messages.push({ role: "user", content: text });
      const sent = performance.now();
      let firstWordMs: number | null = null;
      process.stdout.write("genie › ");
      try {
        const t = await genie.streamTurn(messages);
        for await (const part of t.stream.fullStream) {
          const p = part as { type: string; text?: string; delta?: string; toolName?: string; input?: unknown };
          if (p.type === "text-delta") {
            firstWordMs ??= Math.round(performance.now() - sent);
            process.stdout.write(p.text ?? p.delta ?? "");
          } else if (p.type === "tool-call") {
            firstWordMs ??= Math.round(performance.now() - sent);
            if (p.toolName === "clarify") process.stdout.write((p.input as { question?: string }).question ?? "");
          }
        }
        const s = await t.done;
        if (s.error) console.log(`\n${friendlyError(new Error(s.error)).reply}`);
        messages.push(...((await t.stream.responseMessages) as ModelMessage[]));
        spent += s.usage.costUsd;
        console.log(
          `\n  [tokens ${s.usage.inputTokens} in (${s.usage.cachedInputTokens} cached) / ${s.usage.outputTokens} out · ` +
            `first word ${firstWordMs ?? "—"} ms · total ${s.latencyMs} ms · ${s.steps} steps · ` +
            `$${s.usage.costUsd.toFixed(5)} · running $${spent.toFixed(5)}]\n`,
        );
      } catch (err) {
        console.log(`\n${friendlyError(err).reply}\n`);
        messages.pop();
      }
    }
  } finally {
    rl.close();
    await closeAllMcpClients();
    console.log(`Spent: $${spent.toFixed(5)} (estimate from env prices). Add it to the HANDOFF running total.`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
