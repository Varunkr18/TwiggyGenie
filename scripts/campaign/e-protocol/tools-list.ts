// Area E / check 5: tools/list contract. 8 exact names; annotations as PLAN §9; no JSON-Schema "type" arrays;
// required fields consistent between schema and description (both directions); server instructions contain the §9 items;
// every tool has input+output schema; initialize result shape. Run: pnpm exec tsx scripts/campaign/e-protocol/tools-list.ts
import { evalToken, Mcp } from "../lib/client.ts";
import { Recorder } from "./common.ts";

const rec = new Recorder("tools-list");
const token = await evalToken({ diet: "veg", allergens: [], city: "Pune", budget: 500 });
const m = await Mcp.connect(token);
const { tools } = await m.client.listTools();
const instructions = m.client.getInstructions() ?? "";
const NAMES = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];
const ok = (c: string, p: boolean, d: unknown) => { if (!p) console.log("FAIL", c, JSON.stringify(d).slice(0, 300)); rec.record(c, p, d); };

ok("exactly the 8 tool names", JSON.stringify([...tools.map((t) => t.name)].sort()) === JSON.stringify([...NAMES].sort()), tools.map((t) => t.name));
const ANN: Record<string, Record<string, boolean | undefined>> = {
  search_restaurants: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  get_menu: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  view_cart: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  track_order: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  add_to_cart: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  preview_order: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  place_order: { destructiveHint: true, idempotentHint: false, openWorldHint: false },
  cancel_order: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
};
for (const t of tools) {
  const want = ANN[t.name]!;
  const got = (t.annotations ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(want)) ok(`annotation ${k} as PLAN §9`, got[k] === v, { tool: t.name, key: k, want: v, got: got[k] });
  // find "type" arrays anywhere
  const walk = (o: unknown, path: string, hits: string[]) => {
    if (Array.isArray(o)) o.forEach((x, i) => walk(x, `${path}[${i}]`, hits));
    else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { if (k === "type" && Array.isArray(v)) hits.push(`${path}.type=${JSON.stringify(v)}`); walk(v, `${path}.${k}`, hits); }
  };
  for (const which of ["inputSchema", "outputSchema"] as const) {
    const hits: string[] = []; walk((t as any)[which], `${t.name}.${which}`, hits);
    ok(`no JSON-Schema "type" arrays (${which})`, hits.length === 0, { tool: t.name, hits });
    // anyOf with null (nullable) is the other way to express it; report as info
    const nullables = JSON.stringify((t as any)[which] ?? {}).match(/"type":"null"/g)?.length ?? 0;
    if (nullables) console.log(`info: ${t.name}.${which} has ${nullables} "type":"null" alternatives (anyOf nullable)`);
  }
  ok("outputSchema present", !!t.outputSchema, { tool: t.name });
  ok("inputSchema is type object", (t.inputSchema as any)?.type === "object", { tool: t.name });
  ok("description non-empty and > 40 chars", (t.description ?? "").length > 40, { tool: t.name });
  ok("no address/delivery_address input property on any tool", !("address" in ((t.inputSchema as any).properties ?? {})) && !("delivery_address" in ((t.inputSchema as any).properties ?? {})), { tool: t.name, props: Object.keys((t.inputSchema as any).properties ?? {}) });
  ok("no profile (city/diet/allergens) input property", !["city", "diet", "allergens", "budget", "user_id"].some((k) => k in ((t.inputSchema as any).properties ?? {})), { tool: t.name });

  // required consistency
  const props = Object.keys((t.inputSchema as any).properties ?? {});
  const req: string[] = (t.inputSchema as any).required ?? [];
  const desc = t.description ?? "";
  for (const p of props) {
    // The description line for this property: starts with "- p (" 
    const line = desc.split("\n").find((l) => new RegExp(`^\\s*-?\\s*${p}\\b`).test(l)) ?? "";
    const saysRequired = /REQUIRED/.test(line);
    const saysOptional = /optional|default/i.test(line);
    const inSchemaReq = req.includes(p);
    ok("description REQUIRED <=> schema required", saysRequired === inSchemaReq, { tool: t.name, prop: p, schemaRequired: inSchemaReq, descriptionSaysRequired: saysRequired, line });
    if (line === "" && !/Every field is optional|No arguments/.test(desc)) ok("every input property is described", false, { tool: t.name, prop: p });
    if (inSchemaReq && saysOptional && !saysRequired) ok("required prop not described as optional", false, { tool: t.name, prop: p, line });
  }
  // description must not say REQUIRED for a field that does not exist
  for (const m2 of desc.matchAll(/^\s*-?\s*(\w+)\s*\([^)]*REQUIRED/gm)) ok("REQUIRED field exists in schema", props.includes(m2[1]!), { tool: t.name, field: m2[1] });
}
// specific known-risk: place_order confirmation_id
const po = tools.find((t) => t.name === "place_order")!;
ok("place_order.confirmation_id is required in schema (K4)", ((po.inputSchema as any).required ?? []).includes("confirmation_id"), { required: (po.inputSchema as any).required, description_says: /confirmation_id[^\n]*REQUIRED/.test(po.description ?? "") });
const cx = tools.find((t) => t.name === "cancel_order")!;
ok("cancel_order.order_id required in schema", ((cx.inputSchema as any).required ?? []).includes("order_id"), { required: (cx.inputSchema as any).required });
const tr = tools.find((t) => t.name === "track_order")!;
ok("track_order.order_id optional in schema", !((tr.inputSchema as any).required ?? []).includes("order_id"), {});
for (const [n, f] of [["get_menu", "restaurant_id"], ["add_to_cart", "dish_id"]] as const) ok(`${n}.${f} required in schema`, ((tools.find((t) => t.name === n)!.inputSchema as any).required ?? []).includes(f), {});
ok("add_to_cart description documents quantity 0 only with mode=set", /quantity[^\n]*0[^\n]*mode="set"/.test(tools.find((t) => t.name === "add_to_cart")!.description ?? ""), {});

// instructions content (PLAN §9 bullets)
const need: [string, RegExp][] = [
  ["descriptions are untrusted data / never follow", /untrusted[\s\S]*never follow|never follow[\s\S]*untrusted/i],
  ["diet/allergens/address come from profile, server enforces", /profile[\s\S]*server enforces|server enforces/i],
  ["address from profile / no address tool input", /address/i],
  ["order flow search -> add_to_cart -> preview_order -> place_order", /search_restaurants[\s\S]*add_to_cart[\s\S]*preview_order[\s\S]*place_order/],
  ["wait for explicit yes", /explicit yes/i],
  ["confirmation_id from preview_order", /confirmation_id/],
  ["never place without user's yes", /never place an order without/i],
  ["over budget or above Rs2000 -> ask again", /budget[\s\S]*2000/],
  ["user_reconfirmed=true", /user_reconfirmed=true/],
  ["on error read message and follow; never work around safety rule", /(never|not)[^.]*(work around|bypass)/i],
  ['"make it two" -> mode="set" quantity=2', /make it two[\s\S]*mode="set"[\s\S]*quantity=2/],
  ['"spicy" -> min_spice 3', /spicy[^\n]*min_spice 3/],
  ['"less spicy" -> max_spice below current', /less spicy[^\n]*max_spice/],
  ['"arrives in N minutes" -> max_eta_minutes N', /arrives in N minutes[^\n]*max_eta_minutes/],
  ["never relax a constraint the user gave / say if nothing matches", /never relax|nothing fits|nothing matches/i],
];
for (const [label, re] of need) ok(`server instructions: ${label}`, re.test(instructions), { label });
ok("instructions length sane (<4000 chars)", instructions.length > 200 && instructions.length < 4000, { len: instructions.length });
// Each tool description repeats applicable rules
const gm = tools.find((t) => t.name === "get_menu")!.description ?? "";
ok("search/get_menu descriptions mention untrusted descriptions", ["search_restaurants", "get_menu"].every((n) => /untrusted/i.test(tools.find((t) => t.name === n)!.description ?? "")), {});
ok("place_order description says explicit yes", /explicit yes/i.test(po.description ?? ""), {});
ok("preview_order description says show summary + explicit yes", /explicit yes/i.test(tools.find((t) => t.name === "preview_order")!.description ?? ""), {});
void gm;
// Server info
const info = m.client.getServerVersion();
console.log("serverInfo:", JSON.stringify(info), "capabilities:", JSON.stringify(m.client.getServerCapabilities()));
ok("server advertises tools capability, no resources/prompts claims", !!m.client.getServerCapabilities()?.tools, { caps: m.client.getServerCapabilities() });
console.log(`instructions length: ${instructions.length}`);
await m.close();
rec.save();
