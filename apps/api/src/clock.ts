// The API clock. Always the real time, except in a LOCAL run (sanity chats at a simulated time) where
// LOCAL_FAKE_NOW=<ISO time> starts the clock there and lets it run. Read once from the process env at startup:
// no header, query parameter, body or MCP input ever reaches it.
// Ignored when VERCEL is set (any Vercel deployment) or NODE_ENV=production.

type Env = Record<string, string | undefined>;

/** A simulated clock for a local run, or undefined (the app then uses the real time). */
export function localClock(env: Env, realNow: () => number = Date.now): (() => Date) | undefined {
  if (env.VERCEL || env.NODE_ENV === "production") return undefined;
  const start = Date.parse(env.LOCAL_FAKE_NOW ?? "");
  if (!Number.isFinite(start)) return undefined;
  const offset = start - realNow();
  return () => new Date(realNow() + offset);
}
