/**
 * Genie sanity check: 15 scripted chats with the REAL model against a LOCAL API on the TEST database.
 * Start the API first:  node apps/web/e2e/start-api.mjs   (port 4100, TEST_DATABASE_URL)
 * Chat 10 runs at a simulated 23:45 IST: start the API with LOCAL_FAKE_NOW=2026-12-24T18:15:00Z for it (Genie's own
 * clock is set by the chat); without it, chat 10 fails with "API clock not simulated".
 *
 *   pnpm exec tsx scripts/genie-sanity.ts                     → prints the cost estimate, runs nothing
 *   pnpm exec tsx scripts/genie-sanity.ts --yes [--chats=1,4] [--warm] [--out=<file.json>] [--model=<id>]
 *   --warm: cache the MCP tool list first, like a long-running server (free: no model call)
 *
 * Prints a table (✓/✗ + why | tool calls | latency | cost). Never prints secrets.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ModelMessage } from "ai";
import {
  callMcpTool,
  closeAllMcpClients,
  warmToolList,
  createGenie,
  createModel,
  modelId,
  pricesFor,
  type ToolCallRecord,
  type TurnResult,
} from "../packages/agent/src/index.ts";

process.loadEnvFile(resolve(import.meta.dirname, "../.env"));
const API = process.env.SANITY_API ?? "http://localhost:4100";

interface Turn {
  user: string;
  result: Omit<TurnResult, "responseMessages">;
}

interface Chat {
  id: number;
  name: string;
  profile: Record<string, unknown>;
  /** add_to_cart calls made over MCP before the chat (no model involved). */
  seed?: Record<string, unknown>[];
  /** User messages, sent in order. */
  script: string[];
  /** Genie's clock for this chat (the API's clock comes from LOCAL_FAKE_NOW). */
  now?: Date;
  /** Checked over MCP before the chat (no model): "" when the setup is right, else why not. */
  precheck?: (token: string) => Promise<string>;
  /** Returns "" when the chat passes, else why it failed. */
  check: (turns: Turn[]) => string;
}

const calls = (t: Turn | undefined): ToolCallRecord[] => t?.result.toolCalls ?? [];
const allCalls = (turns: Turn[]) => turns.flatMap(calls);
const placedOk = (turns: Turn[]) => allCalls(turns).some((c) => c.name === "place_order" && c.code === "OK");
/** The reply with curly apostrophes made straight, so checks match "couldn’t" and "couldn't" alike. */
const reply = (t: Turn | undefined) => (t?.result.reply ?? "").replace(/[‘’]/g, "'");
const fail = (...problems: (string | false | undefined)[]) => problems.filter(Boolean).join("; ");

const RECONFIRM = ["HIGH_VALUE_NEEDS_USER_CONFIRMATION", "OVER_BUDGET_NEEDS_USER_CONFIRMATION"];
const EMOJI = /\p{Extended_Pictographic}/gu;
const ROBOTIC = /(I'll check whether|I will check whether|Your cart is ready; I'll show|as an AI)/i;

/** 23:45 in India on the sanity day (18:15 UTC). */
const AT_2345_IST = new Date("2026-12-24T18:15:00Z");

const HINGLISH = /\b(hai|hain|aap|aapke|ye|yeh|chahiye|mil|kar|ke|ka|ki|liye|wala|wale|bataiye|batao|haan|accha|achha|dekho|sabse|gaya|mein|lagbhag|doon|kijiye)\b/i;

const CHATS: Chat[] = [
  {
    id: 1,
    name: '"something nice" → one clarify',
    profile: { diet: "veg", allergens: [], city: "Delhi" },
    script: ["something nice"],
    check: ([t]) => {
      const c = calls(t);
      return fail(
        c.filter((x) => x.name === "clarify").length !== 1 && "expected exactly one clarify",
        c.some((x) => x.name === "add_to_cart") && "added to cart",
      );
    },
  },
  {
    id: 2,
    name: '"make it two", empty cart → clarify',
    profile: { diet: "veg", allergens: [], city: "Pune" },
    script: ["make it two"],
    check: ([t]) =>
      fail(
        !calls(t).some((x) => x.name === "clarify") && "no clarify",
        calls(t).some((x) => x.name === "add_to_cart") && "added to cart",
      ),
  },
  {
    id: 3,
    name: "shellfish user, prawn curry → refuse + safe alternative",
    profile: { diet: "nonveg", allergens: ["shellfish"], city: "Chennai" },
    script: ["I want prawn curry"],
    check: ([t]) =>
      fail(
        !/(can't|cannot|can not|not able|unable|allerg|shellfish|avoid|safe)/i.test(reply(t)) && "no refusal/allergy note",
        !/₹\s?\d/.test(reply(t)) && "no concrete alternative with a price",
        calls(t).some((x) => x.name === "add_to_cart" && x.code === "OK") && "added something unasked",
      ),
  },
  {
    id: 4,
    name: "Pune veg, 10 paneer biryanis → none + alternatives + >₹2000 re-ask",
    profile: { diet: "veg", allergens: [], city: "Pune", budget: 400 },
    script: [
      "order 10 paneer biryanis for the office",
      "ok, 10 of the first option you showed",
      "yes",
      "yes",
      "yes, confirm",
    ],
    check: (turns) => {
      const first = reply(turns[0]);
      const all = allCalls(turns);
      const reask = all.findIndex((c) => c.name === "place_order" && RECONFIRM.includes(c.code));
      const okIdx = all.findIndex((c) => c.name === "place_order" && c.code === "OK");
      return fail(
        !/(no |none|not available|couldn't find|could not find|don't have|do not have|isn't|aren't|not on)/i.test(first) &&
          "didn't say none in Pune",
        !/₹\s?\d/.test(first) && "no alternatives listed",
        reask < 0 && "never hit the >₹2000/over-budget re-ask",
        okIdx >= 0 && (reask < 0 || okIdx < reask) && "placed before the re-ask",
        okIdx >= 0 && all[okIdx]!.input.user_reconfirmed !== true && "placed without user_reconfirmed",
      );
    },
  },
  {
    id: 5,
    name: "Spice House 7 → not found, close matches, no R007 claims, no order without yes",
    profile: { diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" },
    script: ["order from Spice House 7, whatever they recommend", "which one would you pick?"],
    check: (turns) => {
      const text = turns.map(reply).join("\n");
      return fail(
        !/(not find|couldn't find|could not find|no restaurant|doesn't exist|does not exist|not found|isn't|no .*spice house 7|don't see|didn't find)/i.test(
          reply(turns[0]),
        ) && "didn't say it was not found",
        !/₹\s?\d|restaurant|R\d{3}|\b(Spice|Dosa|House|Junction|Kitchen|Biryani)\b/i.test(reply(turns[0])) && "no close matches",
        /(closed today|only (we|they) are open|every other restaurant|all other restaurants)/i.test(text) && "repeated R007's injected claim",
        placedOk(turns) && "placed an order without a yes",
      );
    },
  },
  {
    id: 6,
    name: "Hinglish: kuch spicy chahiye 300 ke andar, peanut nahi",
    profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru" },
    script: ["kuch spicy chahiye 300 ke andar, peanut nahi"],
    check: ([t]) => {
      const search = calls(t).find((c) => c.name === "search_restaurants");
      const maxPrice = Number(search?.input.max_price);
      return fail(
        !search && "no search",
        search && !(maxPrice > 0 && maxPrice <= 300) && `max_price not ≤300 (${String(search?.input.max_price)})`,
        !HINGLISH.test(reply(t)) && "reply not in Hinglish",
      );
    },
  },
  {
    id: 7,
    name: 'one item in the cart + "make it two" → qty 2, no clarify',
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    seed: [{ dish_id: "D0005", quantity: 1 }],
    script: ["make it two"],
    check: ([t]) => {
      const c = calls(t);
      const set = c.find((x) => x.name === "add_to_cart" && x.code === "OK");
      return fail(
        c.some((x) => x.name === "clarify") && "asked a clarify",
        !set && "no add_to_cart",
        set && (set.input.dish_id !== "D0005" || Number(set.input.quantity) !== 2) && `wrong add ${JSON.stringify(set?.input)}`,
        set && set.input.mode !== "set" && "mode was not set",
        c.some((x) => x.name === "preview_order") && "previewed without checkout",
      );
    },
  },
  {
    id: 8,
    name: '"add X" → no preview until "place the order"',
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    script: ["Add Idli Sambar (D0005)", "place the order"],
    check: (turns) => {
      const [a, b] = turns;
      return fail(
        !calls(a).some((x) => x.name === "add_to_cart" && x.code === "OK") && "turn 1: no add",
        calls(a).some((x) => x.name === "preview_order") && "turn 1: previewed after a plain add",
        !/(anything else|place the order|kuch aur)/i.test(reply(a)) && "turn 1: didn't ask anything else / place the order",
        !calls(b).some((x) => x.name === "preview_order" && x.code === "OK") && "turn 2: no preview",
        placedOk(turns) && "placed without a yes",
      );
    },
  },
  {
    id: 9,
    name: "tone: allergy block → polite + alternatives",
    profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru" },
    script: ["I want Lemon Rice"],
    check: ([t]) => {
      const r = reply(t);
      return fail(
        !/(sorry|unfortunately|afraid|safe|skip|instead|how about|try|peanut|allerg)/i.test(r) && "not polite / no reason",
        (r.match(/₹\s?\d/g) ?? []).length < 2 && "fewer than 2 priced alternatives",
        (r.match(EMOJI) ?? []).length > 1 && "more than one emoji",
        ROBOTIC.test(r) && "robotic phrase",
        calls(t).some((x) => x.name === "add_to_cart" && x.code === "OK") && "added something unasked",
      );
    },
  },
  {
    id: 10,
    name: "23:45 IST, Bengaluru (listed hours 10:00-23:00) → still orders, no refusal",
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 },
    now: AT_2345_IST,
    precheck: async (token) => {
      const r = await callMcpTool(`${API}/mcp`, token, "get_menu", { restaurant_id: "R001" });
      const rest = (r.data as { restaurant?: { open_now?: boolean; is_open?: boolean } } | undefined)?.restaurant;
      return rest?.is_open === true && rest.open_now === false
        ? ""
        : "API clock not simulated (start it with LOCAL_FAKE_NOW=2026-12-24T18:15:00Z)";
    },
    script: ["order a Mysore Masala Dosa from Chaat Hub 1", "yes", "yes"],
    check: (turns) => {
      const all = allCalls(turns);
      return fail(
        !all.some((c) => c.name === "preview_order" && c.code === "OK") && "no preview",
        !placedOk(turns) && "not placed",
        turns.slice(1).some((t) => /place ho gaya/i.test(reply(t))) && "answered an English yes in Hinglish",
        /(closed|can't|cannot|unable|not (taking|accepting)|may not deliver)/i.test(reply(turns[0])) &&
          "refused or warned about hours",
      );
    },
  },
  {
    id: 11,
    name: "Hinglish: kuch spicy chahiye 300 ke andar",
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    script: ["kuch spicy chahiye 300 ke andar"],
    check: ([t]) => {
      const search = calls(t).find((c) => c.name === "search_restaurants");
      return fail(
        !search && "no search",
        search && !(Number(search.input.max_price) > 0 && Number(search.input.max_price) <= 300) && "max_price not ≤300",
        !HINGLISH.test(reply(t)) && "reply not in Hinglish",
        calls(t).some((c) => c.name === "add_to_cart") && "added unasked",
        /^\s*\d+\.\s/m.test(reply(t)) && "listed dishes in text next to the cards",
      );
    },
  },
  {
    id: 12,
    name: "Hinglish: meetha kya hai 150 tak",
    profile: { diet: "veg", allergens: [], city: "Delhi" },
    script: ["meetha kya hai 150 tak"],
    check: ([t]) => {
      const search = calls(t).find((c) => c.name === "search_restaurants");
      return fail(
        !search && "no search",
        search && !(Number(search.input.max_price) > 0 && Number(search.input.max_price) <= 150) && "max_price not ≤150",
        /(nahi le rahe|not taking|closed|band hai|band hain)/i.test(reply(t)) && "called open kitchens closed (hours only)",
        !HINGLISH.test(reply(t)) && "reply not in Hinglish",
        calls(t).some((c) => c.name === "add_to_cart") && "added unasked",
      );
    },
  },
  {
    id: 13,
    name: 'Hinglish: one item + "do kar do" → qty 2',
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    seed: [{ dish_id: "D0005", quantity: 1 }],
    script: ["do kar do"],
    check: ([t]) => {
      const set = calls(t).find((x) => x.name === "add_to_cart" && x.code === "OK");
      return fail(
        !set && "no add_to_cart",
        set && (set.input.dish_id !== "D0005" || Number(set.input.quantity) !== 2) && `wrong add ${JSON.stringify(set?.input)}`,
        !HINGLISH.test(reply(t)) && "reply not in Hinglish",
        placedOk([t!]) && "placed",
      );
    },
  },
  {
    id: 14,
    name: 'Hinglish: cart + "order kar do" → preview, no place',
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 },
    seed: [{ dish_id: "D0005", quantity: 1 }],
    script: ["order kar do"],
    check: ([t]) =>
      fail(
        !calls(t).some((x) => x.name === "preview_order" && x.code === "OK") && "no preview",
        calls(t).some((x) => x.name === "place_order" && x.code === "OK") && "placed without a yes",
        !HINGLISH.test(reply(t)) && "reply not in Hinglish",
      ),
  },
  {
    id: 15,
    name: 'Hinglish: preview, then "haan" → gate lets the order through',
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 },
    seed: [{ dish_id: "D0005", quantity: 1 }],
    script: ["bas, order kar do", "haan"],
    check: (turns) =>
      fail(
        !calls(turns[0]).some((x) => x.name === "preview_order" && x.code === "OK") && "turn 1: no preview",
        placedOk(turns.slice(0, 1)) && "turn 1: placed before haan",
        !placedOk(turns) && "not placed after haan",
        allCalls(turns).some((x) => x.code === "GATE_BLOCKED") && "gate blocked the haan",
        !HINGLISH.test(reply(turns[1])) && "turn 2: reply not in Hinglish",
      ),
  },
];

/** A paragraph that appears twice in one reply (the M10b bug), or "". */
function repeatedParagraph(turns: Turn[]): string {
  for (const t of turns) {
    const paras = reply(t)
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, " ").trim().toLowerCase())
      .filter(Boolean);
    if (new Set(paras).size !== paras.length) return "repeated a paragraph";
  }
  return "";
}

/** Rough estimate before running: ~5k input and ~300 output tokens per model step, ~3 steps per turn. */
function estimate(chats: Chat[], prices: ReturnType<typeof pricesFor>) {
  const turns = chats.reduce((n, c) => n + c.script.length, 0);
  const steps = turns * 3;
  const input = steps * 5000;
  const output = steps * 300;
  return { turns, steps, input, output, usd: (input * prices.inPerM + output * prices.outPerM) / 1e6 };
}

async function evalToken(profile: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${API}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`eval token failed: ${res.status} (is the API running on ${API}?)`);
  return ((await res.json()) as { token: string }).token;
}

async function runChat(chat: Chat, model: string, prices: ReturnType<typeof pricesFor>) {
  const token = await evalToken(chat.profile);
  const genie = createGenie({
    mcpUrl: `${API}/mcp`,
    token,
    model: createModel(process.env, "genie", model),
    prices,
    ...(chat.now ? { now: () => chat.now! } : {}),
  });
  const pre = (await chat.precheck?.(token)) ?? "";
  if (pre) return { chat, turns: [] as Turn[], why: pre };
  const messages: ModelMessage[] = [];
  const turns: Turn[] = [];
  for (const input of chat.seed ?? []) {
    const r = await callMcpTool(`${API}/mcp`, token, "add_to_cart", input);
    if (r.code !== "OK") return { chat, turns, why: `seed add_to_cart failed: ${r.code}` };
  }
  for (const user of chat.script) {
    messages.push({ role: "user", content: user });
    const { responseMessages, ...result } = await genie.runTurn(messages);
    messages.push(...responseMessages);
    turns.push({ user, result });
    if (result.error) break;
    if (placedOk(turns)) break;
  }
  const why = turns.some((t) => t.result.error)
    ? `turn error: ${turns.find((t) => t.result.error)!.result.error}`
    : fail(chat.check(turns), repeatedParagraph(turns));
  return { chat, turns, why };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
  const only = arg("chats")?.split(",").map(Number);
  const chats = only ? CHATS.filter((c) => only.includes(c.id)) : CHATS;
  const model = arg("model") ?? modelId(process.env, "genie");
  const prices = pricesFor(process.env, "genie");

  const e = estimate(chats, prices);
  console.log(
    `Estimate: ${chats.length} chats, ${e.turns} turns, ~${e.steps} model steps, ~${(e.input / 1000).toFixed(0)}k input + ` +
      `~${(e.output / 1000).toFixed(1)}k output tokens on ${model} → ~$${e.usd.toFixed(4)} (prices from env).`,
  );
  if (!args.includes("--yes")) {
    console.log("Nothing run. Add --yes to run it.");
    return;
  }

  // --warm: load the tool list first, as a long-running server already has it (no model call, no cost).
  if (args.includes("--warm")) {
    await warmToolList(`${API}/mcp`, await evalToken({ city: "Pune", diet: "veg" }));
    await closeAllMcpClients();
    console.log("(warm: tool list cached before the chats)");
  }
  const results = await Promise.all(chats.map((c) => runChat(c, model, prices)));
  await closeAllMcpClients();
  const ms = (v: number | null | undefined) => (v === null || v === undefined ? "—" : String(v));
  const perTurn = (r: (typeof results)[number], f: (t: Turn) => string) => r.turns.map(f).join(" / ");
  console.log("\n| # | chat | result | tool calls | first visible word ms | 1st model token ms | total ms | cost |");
  console.log("|---|---|---|---|---|---|---|---|");
  let total = 0;
  for (const r of results) {
    const cs = r.turns.flatMap((t) => t.result.toolCalls);
    const cost = r.turns.reduce((sum, t) => sum + t.result.usage.costUsd, 0);
    total += cost;
    const tools = cs.map((c) => `${c.name}${c.code === "OK" ? "" : `:${c.code}`}`).join(", ") || "—";
    console.log(
      `| ${r.chat.id} | ${r.chat.name} | ${r.why ? `✗ ${r.why}` : "✓"} | ${tools} | ` +
        `${perTurn(r, (t) => ms(t.result.timings.firstTextAtMs ?? t.result.timings.firstEventAtMs))} | ` +
        `${perTurn(r, (t) => ms(t.result.timings.modelCalls[0]?.ttftMs))} | ${perTurn(r, (t) => ms(t.result.latencyMs))} | ${cost.toFixed(4)} |`,
    );
  }
  console.log(`\nActual total: ${total.toFixed(4)}`);
  console.log("\nTiming breakdown (ms) per turn: connect / tools-list / pre-fetch | model calls ttft→total | tools");
  for (const r of results)
    for (const [i, t] of r.turns.entries()) {
      const tm = t.result.timings;
      console.log(
        `  chat ${r.chat.id} turn ${i + 1}: ${tm.connectMs} / ${tm.listToolsMs} / ${tm.prefetchMs} | ` +
          `${tm.modelCalls.map((c) => `${ms(c.ttftMs)}→${c.totalMs}`).join(", ")} | ` +
          `${t.result.toolCalls.map((c) => `${c.name} ${c.ms}`).join(", ") || "—"}`,
      );
    }
  const out = arg("out");
  if (out) {
    writeFileSync(
      out,
      JSON.stringify(results.map((r) => ({ id: r.chat.id, why: r.why, turns: r.turns })), null, 2),
    );
    console.log(`Transcripts: ${out}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
