import { describe, expect, it } from "vitest";
import { cartHasItems, customerSystem, nextMove, settleReply, showOrder, transcript } from "./customer.ts";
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
