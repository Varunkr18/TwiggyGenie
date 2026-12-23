"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Posts JSON to one of our /api/session routes; on success goes to `next`, else keeps the API's message. */
export function useSessionAction(
  path: string,
  next: string,
  method: "POST" | "PUT" = "POST",
) {
  const router = useRouter();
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
        router.push(next);
        router.refresh();
        return true;
      }
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setError(data?.message ?? "Something went wrong. Try again in a moment.");
      if (res.status === 401 && method === "PUT") router.push("/login");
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
