import { clearHistory } from "./chat-history";

// Session changes and protected pages. Next's client router caches what it prefetched: a /chat prefetched while
// signed out is the proxy's redirect to /login, and a later router.push("/chat") would replay it. So:
// - nothing prefetches a protected page (AppLink below, used by every Astryx link);
// - every session change (log in, sign up, demo, log out, an expired session) is a full page load, which starts
//   with an empty router cache.

/** Pages that need a session. Keep in step with the matcher in src/proxy.ts (Next needs that list literal). */
export const PROTECTED_PREFIXES = ["/chat", "/restaurants", "/orders", "/profile"] as const;

export function isProtectedPath(href: string): boolean {
  const path = href.split(/[?#]/, 1)[0] ?? "";
  return PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}

/** After the session changed: a full page load to `path`, never a client-side push. */
export function loadAfterSessionChange(path: string): void {
  window.location.assign(path);
}

/** The session expired or was refused: drop the cookie on the server, then the login page (a full load). */
export function endExpiredSession(): void {
  clearHistory();
  // A full load on purpose (see the top of this file); the GET route clears the cookie, then redirects to /login.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/api/session/logout");
}
