// Turns the SDK's own error texts (schema validation, unknown tool) into our {code, message} shape with a
// one-line next step. The SDK answers these before our tool code runs, so this happens on the way out.
import { TOOL_HINTS, TOOL_NAMES, type ToolName } from "./instructions.js";
import { toolError } from "./server.js";

const VALIDATION_PREFIX = /Input validation error: Invalid arguments for tool (\w+): ([\s\S]*)$/;
const UNKNOWN_TOOL = /^MCP error -32602: Tool .* not found$/s;

/** "quantity: expected number" from the SDK's issue lines ("<message> at <path>"), without input values. */
function issueText(raw: string): string {
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5)
    .map((l) => {
      const m = /^(.*) at ([\w.[\]]+)$/.exec(l);
      // Empty or null inputs reach zod as undefined; "received undefined" reads as a client bug, so say "missing or empty".
      const message = m ? m[1]!.replace(/^Invalid input: expected (\w+), received undefined$/, "missing or empty (expected $1)") : l;
      const text = (m ? `${m[2]}: ${message}` : l).replace(/\s+/g, " ");
      return text.length > 140 ? `${text.slice(0, 140)}…` : text;
    });
  return lines.length > 0 ? lines.join("; ") : "the arguments do not match the tool's input schema";
}

/** Our replacement for an SDK error text, or null to leave the result as it is. */
export function rewriteSdkError(text: string, args: unknown): ReturnType<typeof toolError> | null {
  if (UNKNOWN_TOOL.test(text))
    return toolError(
      "VALIDATION_ERROR",
      `VALIDATION_ERROR: unknown tool name. The tools are: ${TOOL_NAMES.join(", ")}. Call tools/list for their inputs.`,
    );
  const m = VALIDATION_PREFIX.exec(text);
  if (!m || !TOOL_NAMES.includes(m[1] as ToolName)) return null;
  const tool = m[1] as ToolName;
  let hint = TOOL_HINTS[tool];
  const dishId = (args as { dish_id?: unknown } | null)?.dish_id;
  if (tool === "add_to_cart" && typeof dishId === "string" && /^\s*r\s*\d/i.test(dishId))
    hint = "That is a restaurant id: dish ids look like D0001. Call get_menu with the restaurant id to find its dish ids.";
  return toolError("VALIDATION_ERROR", `VALIDATION_ERROR: ${issueText(m[2]!)}. ${hint}`);
}

const ALLOWED_KEYS = new Set(["jsonrpc", "id", "method", "params", "result", "error"]);

/** A JSON-RPC 2.0 message shape check (the SDK answers bad shapes with -32700; the spec says -32600). */
export function isJsonRpcMessage(m: unknown): boolean {
  if (typeof m !== "object" || m === null || Array.isArray(m)) return false;
  const o = m as Record<string, unknown>;
  if (o.jsonrpc !== "2.0") return false;
  if (Object.keys(o).some((k) => !ALLOWED_KEYS.has(k))) return false;
  if (o.id !== undefined && typeof o.id !== "string" && typeof o.id !== "number") return false;
  if (typeof o.method === "string")
    return o.params === undefined || (typeof o.params === "object" && o.params !== null && !Array.isArray(o.params));
  // A response from the client (e.g. to an elicitation): needs an id and a result or error.
  return o.id !== undefined && ("result" in o || "error" in o);
}
