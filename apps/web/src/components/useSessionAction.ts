"use client";

import { useState } from "react";
import { endExpiredSession, loadAfterSessionChange } from "@/lib/navigation";

/**
 * Posts JSON to one of our /api/session routes. On success the session changed, so `next` opens with a full page
 * load (never a client push that could replay a cached signed-out redirect); otherwise it keeps the API's message.
 */
export function useSessionAction(
  path: string,
  next: string,
  method: "POST" | "PUT" = "POST",
) {
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  async function run(body?: unknown): Promise<boolean> {
    setError("");
    setIsLoading(true);
    try {
      const res = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.ok) {
        loadAfterSessionChange(next);
        return true;
      }
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setError(data?.message ?? "Something went wrong. Try again in a moment.");
      if (res.status === 401 && method === "PUT") endExpiredSession();
      return false;
    } catch {
      setError("Could not reach Genie. Check your connection and try again.");
      return false;
    } finally {
      setIsLoading(false);
    }
  }

  return { run, error, isLoading };
}
