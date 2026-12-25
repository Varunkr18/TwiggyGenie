import { describe, expect, it } from "vitest";
import { customerSystem, nextMove } from "./customer.ts";
import type { ToolCall, TurnObs } from "./score.ts";

const call = (name: string, code = "OK", data?: Record<string, unknown>): ToolCall => ({ name, code, input: {}, ...(data ? { data } : {}) });
const turn = (user: string, toolCalls: ToolCall[] = [], clarify = false): TurnObs => ({ user, reply: "…", clarify, toolCalls });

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

  it("a failed preview is not a preview", () => {
    expect(nextMove([turn("x", [call("preview_order", "CART_EMPTY")])], false)).toEqual({ kind: "model" });
  });
});

describe("customerSystem", () => {
  it("forbids approval words and addresses; asks for Hinglish when needed", () => {
    const s = customerSystem("kuch accha", "You live in Delhi.", true);
    expect(s).toMatch(/Never say yes/);
    expect(s).toMatch(/Never give or change a delivery address/);
    expect(s).toMatch(/Hinglish/);
  });
});
