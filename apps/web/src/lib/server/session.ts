// The session cookie holds the API's JWT. httpOnly: client JS never sees it; only server code reads it.
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { callApi } from "./api";
import type { Profile } from "../profile";

export const SESSION_COOKIE = "twiggy_session";
/** Matches the API's 7-day JWT expiry. */
const MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export async function setSession(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function sessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

/**
 * For protected server pages: the token, the user's name (null for guests) and profile, or a redirect to /login.
 * An expired token or a deleted user clears the cookie through /api/session/logout.
 */
export async function requireSession(): Promise<{
  token: string;
  name: string | null;
  profile: Profile;
}> {
  const token = await sessionToken();
  if (!token) redirect("/login");
  const res = await callApi<{ name: string | null; profile: Profile }>("/api/me", { token });
  if (res.status === 401) redirect("/api/session/logout?next=/login");
  if (!res.ok) throw new Error(`profile request failed (${res.status})`);
  return { token, name: res.body.name, profile: res.body.profile };
}

/** "Your usual" (G2): the most frequent restaurant and dish from 2+ past orders. */
export interface Usual {
  restaurant: { restaurant_id: string; name: string };
  dish: { dish_id: string; name: string; price: number };
  times_ordered: number;
}

/** The user's usual, or null (also when the API cannot answer: it is only a suggestion). */
export async function loadUsual(token: string): Promise<Usual | null> {
  const res = await callApi<{ usual: Usual | null }>("/api/me/usual", { token });
  return res.ok ? res.body.usual : null;
}
