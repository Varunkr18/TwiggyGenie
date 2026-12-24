// Genie for one web request: the real model (GENIE_MODEL) or, with GENIE_MOCK=1, the scripted mock model
// (Playwright, CI). Never reads or logs the OpenAI key itself; @twiggy/agent takes it from the env.
import "server-only";
import {
  createGenie,
  createModel,
  mockGenieModel,
  pricesFor,
  type GenieOptions,
} from "@twiggy/agent";
import { apiBaseUrl } from "./api";

export const isGenieMock = () => process.env.GENIE_MOCK?.trim() === "1";

export function genieFor(token: string, onToolEnd?: GenieOptions["onToolEnd"]) {
  const mock = isGenieMock();
  return {
    model: mock ? "genie-mock" : (process.env.GENIE_MODEL?.trim() ?? ""),
    genie: createGenie({
      mcpUrl: `${apiBaseUrl()}/mcp`,
      token,
      model: mock ? mockGenieModel() : createModel(process.env, "genie"),
      prices: mock ? undefined : pricesFor(process.env, "genie"),
      onToolEnd,
    }),
  };
}
