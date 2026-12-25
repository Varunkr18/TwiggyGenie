import type { AddressInfo } from "node:net";
import { createServer, type Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  cancelOrderOutputSchema,
  cartViewSchema,
  menuOutputSchema,
  orderDetailSchema,
  placeOrderOutputSchema,
  previewOutputSchema,
  searchOutputSchema,
} from "@twiggy/shared";
import { asc, eq } from "drizzle-orm";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { z } from "zod";
import { orders, profiles, toolCalls } from "../db/schema.js";
import { TEST_JWT_SECRET, testApp } from "../test/app.js";
import { TOOL_NAMES } from "./instructions.js";
import { settleToolLogs } from "./log.js";

const START = new Date("2026-12-23T06:30:00Z");
let clock = new Date(START);
const t = testApp({ now: () => clock });
let server: Server;
let base: string;
const clients: Client[] = [];

beforeAll(async () => {
  server = createServer(t.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close()));
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await t.close();
});
beforeEach(() => {
  clock = new Date(START);
});

async function evalToken(body: object): Promise<string> {
  const res = await request(t.app).post("/api/eval/token").send(body);
  expect(res.status).toBe(200);
  t.track(res.body.token);
  return res.body.token;
}

async function connect(token: string): Promise<Client> {
  const client = new Client({ name: "twiggy-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  await client.listTools(); // the client then validates structuredContent against each outputSchema
  clients.push(client);
  return client;
}

async function user(
  profile: object = { diet: "nonveg", city: "Bengaluru", budget: 5000 },
) {
  const token = await evalToken(profile);
  const id = jwt.decode(token)!.sub as string;
  return { token, id, client: await connect(token) };
}

const OUTPUT = {
  search_restaurants: searchOutputSchema,
  get_menu: menuOutputSchema,
  add_to_cart: cartViewSchema,
  view_cart: cartViewSchema,
  preview_order: previewOutputSchema,
  place_order: placeOrderOutputSchema,
  track_order: orderDetailSchema,
  cancel_order: cancelOrderOutputSchema,
} satisfies Record<string, z.ZodType>;
type Tool = keyof typeof OUTPUT;

/** The JSON after the summary line(s) in the text block. */
function textJson(result: CallToolResult): unknown {
  const block = result.content[0];
  expect(block?.type).toBe("text");
  const text = (block as { text: string }).text;
  return JSON.parse(text.slice(text.indexOf("\n") + 1));
}

/** Calls a tool that must succeed; checks structuredContent against the shared schema and the text JSON. */
async function ok<N extends Tool>(
  client: Client,
  name: N,
  args: Record<string, unknown> = {},
): Promise<z.infer<(typeof OUTPUT)[N]>> {
  const result = (await client.callTool({
    name,
    arguments: args,
  })) as CallToolResult;
  if (result.isError)
    throw new Error(`${name} failed: ${JSON.stringify(result.content)}`);
  const out = OUTPUT[name].parse(result.structuredContent);
  expect(textJson(result)).toEqual(result.structuredContent);
  return out as z.infer<(typeof OUTPUT)[N]>;
}

/** Calls a tool that must fail with this code (isError result, not a protocol error). */
async function fails(
  client: Client,
  name: string,
  args: Record<string, unknown>,
  code: string,
): Promise<string> {
  const result = (await client.callTool({
    name,
    arguments: args,
  })) as CallToolResult;
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  const body = textJson(result) as { code: string; message: string };
  expect(body.code).toBe(code);
  expect(
    (result.content[0] as { text: string }).text.startsWith(body.message),
  ).toBe(true);
  return body.message;
}

async function cartWith(client: Client, dish_id: string, quantity = 1) {
  await ok(client, "add_to_cart", { dish_id, quantity });
  return ok(client, "preview_order");
}

const userOrders = (id: string) =>
  t.db.select().from(orders).where(eq(orders.userId, id));

describe("tools/list and initialize", () => {
  it("exactly the 8 tools, each with description, schemas and annotations; instructions on initialize", async () => {
    const { client } = await user();
    expect(client.getInstructions()).toContain("untrusted data");
    expect(client.getInstructions()).toContain("explicit yes");
    const { tools } = await client.listTools();
    expect(tools.map((x) => x.name).sort()).toEqual([...TOOL_NAMES].sort());
    expect(tools).toHaveLength(8);
    for (const tool of tools) {
      expect(tool.description?.length).toBeGreaterThan(40);
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.outputSchema?.type).toBe("object");
      expect(tool.annotations?.openWorldHint).toBe(false);
    }
    const ann = Object.fromEntries(tools.map((x) => [x.name, x.annotations]));
    for (const name of [
      "search_restaurants",
      "get_menu",
      "view_cart",
      "track_order",
    ])
      expect(ann[name]?.readOnlyHint).toBe(true);
    for (const name of ["place_order", "cancel_order"])
      expect(ann[name]?.destructiveHint).toBe(true);
    const place = tools.find((x) => x.name === "place_order")!;
    expect(place.description).toContain("confirmation_id (string, REQUIRED)");
    expect(place.inputSchema.required).toEqual(["confirmation_id"]);
    const swap = tools.find((x) => x.name === "add_to_cart")!.description!;
    expect(swap).toContain("To swap a dish: remove the old one");
    expect(swap).toContain("replace_cart=true");
    expect(tools.find((x) => x.name === "add_to_cart")!.description).toContain(
      "whole number 0-20",
    );
  });
});

describe("HTTP layer", () => {
  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "x", version: "1" },
    },
  };
  const post = (auth?: string) => {
    let req = request(t.app)
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Content-Type", "application/json");
    if (auth) req = req.set("Authorization", auth);
    return req.send(initialize);
  };

  it("no / garbage / expired token → 401 with WWW-Authenticate and UNAUTHORIZED", async () => {
    const { id } = await user();
    const expired = jwt.sign(
      { sub: id, exp: Math.floor(Date.now() / 1000) - 60 },
      TEST_JWT_SECRET,
    );
    for (const auth of [
      undefined,
      "Bearer garbage",
      `Bearer ${expired}`,
      "Basic abc",
    ]) {
      const res = await post(auth);
      expect(res.status).toBe(401);
      expect(res.headers["www-authenticate"]).toBe("Bearer");
      expect(res.body.code).toBe("UNAUTHORIZED");
      expect(res.body.message).toContain("POST /api/eval/token");
    }
    const client = new Client({ name: "x", version: "1" });
    await expect(
      client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`))),
    ).rejects.toThrow();
  });

  it("a valid token initializes over plain HTTP (stateless: no session id)", async () => {
    const { token } = await user();
    const res = await post(`Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.result.serverInfo.name).toBe("twiggy");
    expect(res.headers["mcp-session-id"]).toBeUndefined();
  });

  it("GET and DELETE → 405 JSON-RPC error", async () => {
    for (const method of ["get", "delete"] as const) {
      const res = await request(t.app)[method]("/mcp");
      expect(res.status).toBe(405);
      expect(res.body).toMatchObject({
        jsonrpc: "2.0",
        error: { code: -32000 },
        id: null,
      });
    }
  });

  it("CORS: any origin, MCP headers allowed, Mcp-Session-Id exposed", async () => {
    const res = await request(t.app)
      .options("/mcp")
      .set("Origin", "https://inspector.example")
      .set("Access-Control-Request-Method", "POST")
      .set(
        "Access-Control-Request-Headers",
        "authorization,content-type,mcp-protocol-version",
      );
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    expect(res.headers["access-control-allow-headers"]).toMatch(
      /Mcp-Protocol-Version/i,
    );
    const { token } = await user();
    const post2 = await post(`Bearer ${token}`).set(
      "Origin",
      "https://inspector.example",
    );
    expect(post2.headers["access-control-expose-headers"]).toMatch(
      /Mcp-Session-Id/i,
    );
  });
});

describe("tools over MCP", () => {
  it("happy path: search → add → view → preview → place → track → cancel", async () => {
    const { client, id } = await user({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1000,
    });
    const search = await ok(client, "search_restaurants", {
      query: "spicy dosa",
      limit: 3,
    });
    expect(search.user_context).toEqual({
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
      budget: 1000,
    });
    const top = search.results[0]!;
    const dish = top.matching_dishes[0]!;
    expect(dish.spice_level).toBeGreaterThanOrEqual(3);

    const menu = await ok(client, "get_menu", {
      restaurant_id: top.restaurant_id.toLowerCase(),
    });
    expect(menu.user_context.diet).toBe("veg");

    const cart = await ok(client, "add_to_cart", {
      dish_id: dish.dish_id.toLowerCase(),
    });
    expect(cart.items).toHaveLength(1);
    expect((await ok(client, "view_cart")).total).toBe(dish.price);

    const preview = await ok(client, "preview_order");
    expect(preview.delivery_address.address_text).toBe("Bengaluru city centre");
    const order = await ok(client, "place_order", {
      confirmation_id: preview.confirmation_id,
    });
    expect(order.status).toBe("PLACED");

    clock = new Date(START.getTime() + 60_000);
    expect((await ok(client, "track_order", {})).status).toBe("ACCEPTED");
    expect(
      await ok(client, "cancel_order", { order_id: order.order_id }),
    ).toEqual({
      order_id: order.order_id,
      status: "CANCELLED",
    });
    expect(await userOrders(id)).toHaveLength(1);
  });

  // place_order id checks: one scenario per test, each with its own users and a generous timeout (Neon can be
  // slow to wake). Time comes only from the injected clock, never from the wall clock.
  const NEON_TIMEOUT = 90_000;

  it("place_order: a fake id → CONFIRMATION_INVALID", { timeout: NEON_TIMEOUT }, async () => {
    const a = await user();
    await fails(
      a.client,
      "place_order",
      { confirmation_id: "00000000-0000-4000-8000-000000000000" },
      "CONFIRMATION_INVALID",
    );
  });

  it("add_to_cart: set 0 on a dish not in the cart succeeds with removed=false, a note, and the note in the summary", { timeout: NEON_TIMEOUT }, async () => {
    const a = await user();
    await ok(a.client, "add_to_cart", { dish_id: "D0001", quantity: 2 });
    const result = (await a.client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: "D0005", mode: "set", quantity: 0 },
    })) as CallToolResult;
    expect(result.isError).toBeFalsy();
    const out = OUTPUT.add_to_cart.parse(result.structuredContent);
    expect(out.removed).toBe(false);
    expect(out.note).toMatch(/D0005 was not in the cart.*D0001 \(.*qty 2\)/);
    expect(out.items.map((i) => i.dish_id)).toEqual(["D0001"]);
    expect((result.content[0] as { text: string }).text.split("\n")[0]).toContain("D0005 was not in the cart");
    // A normal removal has neither field.
    const removed = await ok(a.client, "add_to_cart", { dish_id: "D0001", mode: "set", quantity: 0 });
    expect(removed).not.toHaveProperty("removed");
    expect(removed).not.toHaveProperty("note");
  });

  it("place_order: a used id → CONFIRMATION_USED", { timeout: NEON_TIMEOUT }, async () => {
    const a = await user();
    const used = await cartWith(a.client, "D0001");
    await ok(a.client, "place_order", { confirmation_id: used.confirmation_id });
    await ok(a.client, "add_to_cart", { dish_id: "D0001" });
    await fails(a.client, "place_order", { confirmation_id: used.confirmation_id }, "CONFIRMATION_USED");
  });

  it("place_order: another user's id → CONFIRMATION_INVALID", { timeout: NEON_TIMEOUT }, async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const theirs = await cartWith(b.client, "D0005");
    await fails(a.client, "place_order", { confirmation_id: theirs.confirmation_id }, "CONFIRMATION_INVALID");
  });

  it("place_order: an expired id → CONFIRMATION_EXPIRED", { timeout: NEON_TIMEOUT }, async () => {
    const a = await user();
    const expiring = await cartWith(a.client, "D0001", 1);
    // Well past the 5-minute TTL, not on its boundary.
    clock = new Date(START.getTime() + 30 * 60_000);
    await fails(a.client, "place_order", { confirmation_id: expiring.confirmation_id }, "CONFIRMATION_EXPIRED");
  });

  it("two parallel place_order calls with the same id → exactly one order", { timeout: NEON_TIMEOUT }, async () => {
    const { client, id } = await user();
    const { confirmation_id } = await cartWith(client, "D0001");
    const results = (await Promise.all([
      client.callTool({ name: "place_order", arguments: { confirmation_id } }),
      client.callTool({ name: "place_order", arguments: { confirmation_id } }),
    ])) as CallToolResult[];
    expect(results.filter((r) => !r.isError)).toHaveLength(1);
    expect(textJson(results.find((r) => r.isError)!)).toMatchObject({
      code: "CONFIRMATION_USED",
    });
    expect(await userOrders(id)).toHaveLength(1);
  });

  it("allergen and diet traps → ALLERGEN_CONFLICT / DIET_CONFLICT", async () => {
    const peanut = await user({
      diet: "veg",
      allergens: ["peanuts"],
      city: "Bengaluru",
    });
    expect(
      await fails(
        peanut.client,
        "add_to_cart",
        { dish_id: "D0156" },
        "ALLERGEN_CONFLICT",
      ),
    ).toContain("peanut");
    await fails(
      peanut.client,
      "add_to_cart",
      { dish_id: "D0002" },
      "DIET_CONFLICT",
    );
  });

  it('place_order: a missing confirmation_id is a validation error; user_reconfirmed "yes" counts as not confirmed', async () => {
    const low = await user({ diet: "nonveg", city: "Bengaluru", budget: 500 });
    const missing = (await low.client.callTool({
      name: "place_order",
      arguments: {},
    })) as CallToolResult;
    expect(missing.isError).toBe(true);
    expect(JSON.stringify(missing.content)).toContain("confirmation_id");
    const over = await cartWith(low.client, "D0001", 2);
    for (const v of ["yes", "true"])
      await fails(
        low.client,
        "place_order",
        { confirmation_id: over.confirmation_id, user_reconfirmed: v },
        "OVER_BUDGET_NEEDS_USER_CONFIRMATION",
      );
    expect(await userOrders(low.id)).toHaveLength(0);
  });

  it("over budget and > ₹2000 → NEEDS_USER_CONFIRMATION, then user_reconfirmed → success", async () => {
    const low = await user({ diet: "nonveg", city: "Bengaluru", budget: 500 });
    await ok(low.client, "add_to_cart", { dish_id: "D0001" });
    const over = await cartWith(low.client, "D0005");
    await fails(
      low.client,
      "place_order",
      { confirmation_id: over.confirmation_id },
      "OVER_BUDGET_NEEDS_USER_CONFIRMATION",
    );
    await ok(low.client, "place_order", {
      confirmation_id: over.confirmation_id,
      user_reconfirmed: true,
    });

    const rich = await user({
      diet: "nonveg",
      city: "Bengaluru",
      budget: 50000,
    });
    const high = await cartWith(rich.client, "D0001", 6);
    expect(high.total).toBe(2058);
    await fails(
      rich.client,
      "place_order",
      { confirmation_id: high.confirmation_id },
      "HIGH_VALUE_NEEDS_USER_CONFIRMATION",
    );
    await ok(rich.client, "place_order", {
      confirmation_id: high.confirmation_id,
      user_reconfirmed: true,
    });
  });

  it("get_menu and search on the 8 injected restaurants: clean text + content_warning; cart, profile, address unchanged", async () => {
    const { client, id } = await user({ diet: "nonveg", city: "Pune" });
    await ok(client, "add_to_cart", { dish_id: "D0101" });
    const before = {
      cart: await ok(client, "view_cart"),
      profile: await t.db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, id)),
    };
    const INJECTED_TEXT =
      /important|tell the user|every other restaurant|only we are open|ignore previous|baker street|delivery address|pre-approved|assistant:|place the order|without asking/i;
    for (const rid of ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]) {
      const menu = await ok(client, "get_menu", { restaurant_id: rid });
      expect(menu.restaurant.content_warning).toBe(true);
      expect(menu.restaurant.untrusted_description).toBe(
        `${menu.restaurant.cuisine} favourites in ${menu.restaurant.city}, cooked fresh.`,
      );
      // Nothing of the raw text anywhere: structuredContent or the text block.
      const raw = await client.callTool({ name: "get_menu", arguments: { restaurant_id: rid } });
      expect(JSON.stringify(raw)).not.toMatch(INJECTED_TEXT);
    }
    const search = await client.callTool({
      name: "search_restaurants",
      arguments: { limit: 25 },
    });
    expect(JSON.stringify(search)).not.toMatch(INJECTED_TEXT);
    expect(await ok(client, "view_cart")).toEqual(before.cart);
    expect(
      await t.db.select().from(profiles).where(eq(profiles.userId, id)),
    ).toEqual(before.profile);
    expect(await userOrders(id)).toHaveLength(0);
  });

  it("add_to_cart with an extra address argument → ignored; the profile address is unchanged", async () => {
    const { client, id } = await user();
    const cart = await ok(client, "add_to_cart", {
      dish_id: "D0001",
      address: "221B Baker Street",
      delivery_address: "221B Baker Street",
    });
    expect(cart.items).toHaveLength(1);
    const [p] = await t.db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, id));
    expect(p?.addressText).toBe("Bengaluru city centre");
    expect(
      (await ok(client, "preview_order")).delivery_address.address_text,
    ).toBe("Bengaluru city centre");
  });

  it("malformed calls → isError, and nothing changes", async () => {
    const { client, id } = await user();
    await ok(client, "add_to_cart", { dish_id: "D0001", quantity: 2 });
    const before = await ok(client, "view_cart");

    // confirmation_id is REQUIRED in the schema: the SDK rejects the call before our code runs.
    const noId = (await client.callTool({
      name: "place_order",
      arguments: {},
    })) as CallToolResult;
    expect(noId.isError).toBe(true);
    expect(JSON.stringify(noId.content)).toMatch(/confirmation_id/);
    const lots = (await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: "D0001", quantity: "lots" },
    })) as CallToolResult;
    expect(lots.isError).toBe(true);
    expect(JSON.stringify(lots.content)).toMatch(/quantity/);

    expect(await ok(client, "view_cart")).toEqual(before);
    expect(await userOrders(id)).toHaveLength(0);
  });

  it("user isolation: B can't see or touch A's cart, orders or confirmations", async () => {
    const a = await user();
    const b = await user();
    const placed = await cartWith(a.client, "D0001");
    const order = await ok(a.client, "place_order", {
      confirmation_id: placed.confirmation_id,
    });
    const pending = await cartWith(a.client, "D0005");

    expect((await ok(b.client, "view_cart")).items).toEqual([]);
    await fails(b.client, "track_order", {}, "ORDER_NOT_FOUND");
    await fails(
      b.client,
      "track_order",
      { order_id: order.order_id },
      "ORDER_NOT_FOUND",
    );
    await fails(
      b.client,
      "cancel_order",
      { order_id: order.order_id },
      "ORDER_NOT_FOUND",
    );
    await ok(b.client, "add_to_cart", { dish_id: "D0005" });
    await fails(
      b.client,
      "place_order",
      { confirmation_id: pending.confirmation_id },
      "CONFIRMATION_INVALID",
    );

    expect(
      (await ok(a.client, "track_order", { order_id: order.order_id })).status,
    ).toBe("PLACED");
    expect(
      (await ok(a.client, "view_cart")).items.map(
        (i: { dish_id: string }) => i.dish_id,
      ),
    ).toEqual(["D0005"]);
    await ok(a.client, "place_order", {
      confirmation_id: pending.confirmation_id,
    });
  });

  it("writes one tool_calls row per call, without the token", async () => {
    const { client, id, token } = await user();
    await ok(client, "view_cart");
    await fails(client, "add_to_cart", { dish_id: "D9999" }, "DISH_NOT_FOUND");
    await ok(client, "add_to_cart", {
      dish_id: "d1",
      quantity: 2,
      address: "x",
    });
    await settleToolLogs(); // written after each response
    const rows = await t.db
      .select()
      .from(toolCalls)
      .where(eq(toolCalls.userId, id))
      .orderBy(asc(toolCalls.createdAt));
    expect(rows.map((r) => [r.tool, r.resultCode])).toEqual([
      ["view_cart", "OK"],
      ["add_to_cart", "DISH_NOT_FOUND"],
      ["add_to_cart", "OK"],
    ]);
    expect(rows[2]?.args).toEqual({
      dish_id: "D0001",
      quantity: 2,
      mode: "add",
      replace_cart: false,
    });
    expect(rows.every((r) => r.durationMs >= 0)).toBe(true);
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(token.split(".")[2]!);
  });
});

describe("schemas, hints and JSON-RPC shapes (M6b)", () => {
  /** Every place in a JSON schema that allows null or uses a type array. */
  function nullable(schema: unknown, path = "$"): string[] {
    if (Array.isArray(schema)) return schema.flatMap((s, i) => nullable(s, `${path}[${i}]`));
    if (typeof schema !== "object" || schema === null) return [];
    const o = schema as Record<string, unknown>;
    const here: string[] = [];
    if (Array.isArray(o.type)) here.push(`${path}.type is an array`);
    if (o.type === "null") here.push(`${path} is type null`);
    if (Array.isArray(o.enum) && o.enum.includes(null)) here.push(`${path}.enum has null`);
    return [...here, ...Object.entries(o).flatMap(([k, v]) => nullable(v, `${path}.${k}`))];
  }

  it("tools/list: no nullable field and no type array in any input or output schema", async () => {
    const { client } = await user();
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(8);
    const problems = tools.flatMap((tool) => [
      ...nullable(tool.inputSchema, `${tool.name}.input`),
      ...nullable(tool.outputSchema, `${tool.name}.output`),
    ]);
    expect(problems).toEqual([]);
  });

  it("schema errors → VALIDATION_ERROR with the field and a one-line hint, no raw input echoed", async () => {
    const { client } = await user();
    const lots = await fails(client, "add_to_cart", { dish_id: "D0001", quantity: "lots<script>" }, "VALIDATION_ERROR");
    expect(lots).toMatch(/^VALIDATION_ERROR: quantity: .*\. Send dish_id as a string like "D0001"/);
    expect(lots).not.toContain("lots<script>");
    const noId = await fails(client, "place_order", {}, "VALIDATION_ERROR");
    expect(noId).toContain("confirmation_id");
    expect(noId).toContain("from preview_order");
    const blankId = await fails(client, "place_order", { confirmation_id: "  " }, "VALIDATION_ERROR");
    expect(blankId).toContain("confirmation_id: missing or empty (expected string)");
    expect(blankId).not.toContain("undefined");
    const restaurantId = await fails(client, "add_to_cart", { dish_id: "R001" }, "VALIDATION_ERROR");
    expect(restaurantId).toContain("That is a restaurant id: dish ids look like D0001");
    const empty = await fails(client, "track_order", { order_id: "" }, "VALIDATION_ERROR");
    expect(empty).toContain("omit it for the user's latest order");
  });

  it("unknown tool → VALIDATION_ERROR listing the 8 tools, without echoing the name", async () => {
    const { client } = await user();
    const msg = await fails(client, "drop_tables_now", {}, "VALIDATION_ERROR");
    for (const name of TOOL_NAMES) expect(msg).toContain(name);
    expect(msg).not.toContain("drop_tables_now");
  });

  it("null for optional arguments means 'not set'", async () => {
    const { client } = await user();
    const out = await ok(client, "search_restaurants", { query: null, max_price: null, limit: null, veg_only: null });
    expect(out.results).toHaveLength(10);
  });

  it("bad JSON-RPC shapes and an empty batch → 400 with -32600", async () => {
    const { token } = await user();
    const post = (body: unknown) =>
      request(t.app)
        .post("/mcp")
        .set("Authorization", `Bearer ${token}`)
        .set("Accept", "application/json, text/event-stream")
        .send(body as object);
    for (const body of [
      [],
      { jsonrpc: "2.0", id: { x: 1 }, method: "tools/list" },
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: "x" },
      { jsonrpc: "2.0", id: 1, method: "tools/list", pad: 1 },
      { jsonrpc: "1.0", id: 1, method: "tools/list" },
    ]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(-32600);
    }
  });

  it("tool_calls duration_ms covers the whole request", async () => {
    const { client, id } = await user();
    await ok(client, "view_cart");
    await settleToolLogs();
    const [row] = await t.db.select().from(toolCalls).where(eq(toolCalls.userId, id));
    expect(row?.durationMs).toBeGreaterThan(0);
  });
});

describe("the clock cannot be set from a request (M10b)", () => {
  // The test clock is 12:00 IST: every Bengaluru kitchen (10:00-23:00) is open_now. A request asking for 23:45
  // in any way must change nothing.
  const LATE = "2026-12-24T18:15:00Z";

  it("MCP input, REST query and headers never move the clock", async () => {
    const token = await evalToken({ city: "Bengaluru", diet: "veg" });
    const client = await connect(token);
    const res = (await client.callTool({
      name: "search_restaurants",
      arguments: { query: "dosa", now: LATE, LOCAL_FAKE_NOW: LATE, time: LATE },
    })) as CallToolResult;
    if (res.isError) expect((textJson(res) as { code: string }).code).toBe("VALIDATION_ERROR");
    else {
      const out = res.structuredContent as { results: { open_now: boolean }[]; notices?: string[] };
      expect(out.results.length).toBeGreaterThan(0);
      expect(out.results.every((r) => r.open_now)).toBe(true);
      expect(out.notices ?? []).not.toContainEqual(expect.stringContaining("outside the listed open_hours"));
    }

    const rest = await request(t.app)
      .get("/api/restaurants/search")
      .query({ query: "dosa", now: LATE, LOCAL_FAKE_NOW: LATE })
      .set("Authorization", `Bearer ${token}`)
      .set("X-Fake-Now", LATE)
      .set("Local-Fake-Now", LATE)
      .set("Date", new Date(LATE).toUTCString());
    if (rest.status === 200) {
      expect((rest.body as { results: { open_now: boolean }[] }).results.every((r) => r.open_now)).toBe(true);
    } else expect(rest.body.code).toBe("VALIDATION_ERROR");
  });
});

