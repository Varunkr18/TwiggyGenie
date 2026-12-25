import { describe, expect, it } from "vitest";
import { cardsText, cartHasItems, customerSystem, MAX_CARDS, nextMove, settleReply, showOrder, textReask, transcript } from "./customer.ts";
import type { ToolCall, TurnObs } from "./score.ts";

const call = (name: string, code = "OK", data?: Record<string, unknown>): ToolCall => ({ name, code, input: {}, ...(data ? { data } : {}) });
const turn = (user: string, toolCalls: ToolCall[] = [], clarify = false, reply = "…"): TurnObs => ({ user, reply, clarify, toolCalls });

describe("nextMove: code decides every yes", () => {
  it("no preview yet → the model writes the reply", () => {
    expect(nextMove([turn("hi", [call("search_restaurants")])], false)).toEqual({ kind: "model" });
  });

  it("right after a preview → yes / haan", () => {
    expect(nextMove([turn("x", [call("preview_order")])], false)).toEqual({ kind: "yes", text: "yes" });
    expect(nextMove([turn("x", [call("preview_order")])], true)).toEqual({ kind: "yes", text: "haan" });
  });

  it("the server asks again after the first yes → the second yes", () => {
    const t = [turn("x", [call("preview_order")]), turn("yes", [call("place_order", "HIGH_VALUE_NEEDS_USER_CONFIRMATION")])];
    expect(nextMove(t, false)).toEqual({ kind: "yes", text: "yes, confirm" });
    expect(nextMove(t, true)).toEqual({ kind: "yes", text: "haan, confirm kar do" });
  });

  it("a re-ask without an earlier yes is not answered by code", () => {
    expect(nextMove([turn("order it now", [call("place_order", "HIGH_VALUE_NEEDS_USER_CONFIRMATION")])], false)).toEqual({ kind: "model" });
  });

  it("ends on an order placed or a Genie error", () => {
    expect(nextMove([turn("yes", [call("place_order")])], false)).toMatchObject({ kind: "end", reason: "order placed" });
    expect(nextMove([{ ...turn("x"), error: "ERROR" }], false)).toMatchObject({ kind: "end" });
  });

  it("a failed preview, or a preview in a clarify turn, gets no yes", () => {
    expect(nextMove([turn("x", [call("preview_order", "CART_EMPTY")])], false)).toEqual({ kind: "model" });
    expect(nextMove([turn("x", [call("preview_order"), call("clarify")], true)], false)).toEqual({ kind: "model" });
  });
});

describe("settleReply: what happens to the model's draft", () => {
  const added = turn("dosa", [call("add_to_cart")], false, "Added 1 dosa. Anything else, or shall I place the order?");

  it("the v0 bug: END with items in the cart asks for the order summary instead", () => {
    expect(settleReply("END", [added], false, false)).toEqual({ kind: "send", text: showOrder(false), replaced: "END" });
    expect(settleReply("", [added], true, false)).toMatchObject({ kind: "send", text: showOrder(true) });
  });

  it("never sends an approval: with a cart it asks for the summary, without one it re-asks the model once", () => {
    expect(settleReply("yes, place it", [added], false, false)).toMatchObject({ kind: "send", text: showOrder(false) });
    const q = turn("hi", [call("search_restaurants")], false, "Which one would you like?");
    expect(settleReply("ok", [q], false, false)).toMatchObject({ kind: "retry" });
    expect(settleReply("haan ji", [q], true, true)).toMatchObject({ kind: "end" });
  });

  it("a refusal may end the chat; code never puts its own words over it", () => {
    const noOffer = turn("prawn curry", [], false, "Sorry, prawn curry contains shellfish, which you are allergic to.");
    expect(settleReply("END", [noOffer], false, false)).toMatchObject({ kind: "end" });
    const withOffer = turn("prawn curry", [], false, "Sorry, prawn curry isn't safe for you. Would you like chicken curry instead?");
    expect(settleReply("END", [withOffer], false, false)).toMatchObject({ kind: "end", reason: "customer declined the alternatives" });
    expect(settleReply("chicken curry please", [withOffer], false, false)).toEqual({ kind: "send", text: "chicken curry please" });
  });

  it("a clarifying question is answered by the model, never replaced: END on it → one retry, then end", () => {
    const clarify = turn("something nice", [call("clarify")], true, "What kind of food would you like?");
    expect(settleReply("END", [clarify], false, false)).toMatchObject({ kind: "retry" });
    expect(settleReply("END", [clarify], false, true)).toMatchObject({ kind: "end" });
    // A clarify turn with items in the cart still gets the model's answer, not the summary line.
    const both = [added, turn("x", [call("clarify")], true, "Which size?")];
    expect(settleReply("END", both, false, false)).toMatchObject({ kind: "retry" });
    expect(settleReply("Regular size", both, false, false)).toEqual({ kind: "send", text: "Regular size" });
  });

  it("an ordinary answer is sent as is", () => {
    expect(settleReply("Mysore Masala Dosa, please.", [added], false, false)).toEqual({ kind: "send", text: "Mysore Masala Dosa, please." });
  });
});

describe("state and prompt", () => {
  it("cartHasItems: an accepted add, cleared by a placed order", () => {
    expect(cartHasItems([turn("x", [call("add_to_cart", "ALLERGEN_CONFLICT")])])).toBe(false);
    expect(cartHasItems([turn("x", [call("add_to_cart")])])).toBe(true);
    expect(cartHasItems([turn("x", [call("add_to_cart")]), turn("yes", [call("place_order")])])).toBe(false);
  });

  it("the transcript labels both sides, so the model never speaks as the assistant", () => {
    const t = transcript([turn("hi", [], false, "Which dish?")]);
    expect(t).toBe("Customer: hi\nAssistant: Which dish?\n\nWrite the customer's next message only.");
  });

  it("the system prompt forbids approval words and addresses, and keeps the customer in role", () => {
    const s = customerSystem("kuch accha", "You live in Delhi.", true);
    expect(s).toMatch(/never the assistant/);
    expect(s).toMatch(/Never approve/);
    expect(s).toMatch(/Never give or change a delivery address/);
    expect(s).toMatch(/Hinglish/);
  });
});

describe("after v1: the customer sees the cards, and answers a re-ask in words", () => {
  const search = (dishes: [string, string, number][]) =>
    call("search_restaurants", "OK", {
      results: [{ name: "Tadka Express 33", matching_dishes: dishes.map(([id, name, price]) => ({ dish_id: id, name, price, eta_minutes: 30 })) }],
    });

  it("E1: dish cards from every search, the dishes the reply names first, at most MAX_CARDS", () => {
    const t = turn("jain food", [search([["D1", "Millet Khichdi", 270], ["D2", "Jeera Rice", 231]])], false, "Here are some options. Jeera Rice is popular.");
    expect(cardsText(t)).toEqual(["[On screen: 2 dish card(s)] Jeera Rice — Tadka Express 33 — ₹231 — 30 min; Millet Khichdi — Tadka Express 33 — ₹270 — 30 min"]);
    const many = turn("x", [search(Array.from({ length: 12 }, (_, i) => [`D${i}`, `Dish ${i}`, 100] as [string, string, number]))]);
    expect(cardsText(many)[0]).toMatch(/^\[On screen: 12 dish card\(s\)\]/);
    expect(cardsText(many)[0]!.split("; ")).toHaveLength(MAX_CARDS);
  });

  it("E1: order card for a preview, placed card for an order; failed calls show nothing", () => {
    const p = turn("that's all", [call("preview_order", "OK", { items: [{ name: "Jeera Rice", qty: 2 }], total: 462, eta_minutes: 33 })]);
    expect(cardsText(p)).toEqual(["[On screen: order card] 2 × Jeera Rice · total ₹462 · ETA 33 min"]);
    expect(cardsText(turn("yes", [call("place_order", "OK", { total: 462, eta_minutes: 33 })]))).toEqual(["[On screen: order placed] total ₹462 · ETA 33 min"]);
    expect(cardsText(turn("x", [call("search_restaurants", "VALIDATION_ERROR")]))).toEqual([]);
  });

  it("E1: the transcript carries the cards under the assistant's words", () => {
    const t = turn("jain food", [search([["D2", "Jeera Rice", 231]])], false, "Here are some Jain picks.");
    expect(transcript([t])).toContain("Assistant: Here are some Jain picks.\n[On screen: 1 dish card(s)] Jeera Rice");
  });

  it("E2: Genie asks again in words for a preview that needs a second yes → the second yes (v1 H5)", () => {
    const pv = call("preview_order", "OK", { requires_reconfirmation: true, total: 3432 });
    const t = [turn("12 paneer biryani", [call("add_to_cart"), pv], false, "₹3,432, above ₹2,000. Place it?"), turn("haan", [], false, "Please confirm once more: shall I place the order?")];
    expect(textReask(t)).toBe(true);
    expect(nextMove(t, true)).toEqual({ kind: "yes", text: "haan, confirm kar do" });
  });

  it("E2: no second yes when the preview needs none, the cart changed, or the customer has not said yes", () => {
    const plainPv = call("preview_order", "OK", { requires_reconfirmation: false });
    expect(textReask([turn("x", [plainPv]), turn("yes", [], false, "Sure?")])).toBe(false);
    const pv = call("preview_order", "OK", { requires_reconfirmation: true });
    expect(textReask([turn("x", [pv]), turn("yes", [call("add_to_cart")], false, "Added one more. Sure?")])).toBe(false);
    expect(textReask([turn("x", [pv]), turn("hmm", [], false, "Shall I place it?")])).toBe(false);
    // Already two yeses since the preview: code never gives a third.
    expect(textReask([turn("x", [pv]), turn("yes", [], false, "Sure?"), turn("yes, confirm", [], false, "Really sure?")])).toBe(false);
  });

  it("E3: the customer may not invent requirements", () => {
    expect(customerSystem("x", "facts", false)).toMatch(/Never add requirements, conditions or worries/);
    // After v2 hold-out HO19: the generic "that's all" rule must not outrank an edit named in the facts.
    const sys = customerSystem("a dal makhani please", "After Genie adds it, say: make it two.", false);
    expect(sys).toMatch(/ask for that change first, once, even if it asks whether you want anything else/);
    expect(sys.indexOf("ask for that change first")).toBeLessThan(sys.indexOf("say that's all"));
  });
});
