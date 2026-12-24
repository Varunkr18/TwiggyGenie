import type { ProfileInput } from "@twiggy/shared";
import { inArray } from "drizzle-orm";
import { expect } from "vitest";
import { createDb } from "../db/index.js";
import { users } from "../db/schema.js";
import { safeTestDatabaseUrl } from "../db/targets.js";
import { ApiError } from "../http/errors.js";
import { createCommerce } from "../services/index.js";
import { type AuthUser, createUserWithProfile } from "../users/service.js";

/** Noon in India (06:30 UTC). */
export const START = new Date("2026-12-23T06:30:00Z");

/**
 * Services on the test database with a fake clock. Every user it creates is deleted in close().
 * Use: const h = commerceHarness(); afterAll(() => h.close());
 */
export function commerceHarness() {
  const handle = createDb(safeTestDatabaseUrl(), { max: 4 });
  let clock = new Date(START);
  const created: string[] = [];
  const deps = { getDb: () => handle.db, now: () => clock, simSpeed: 1 };
  return {
    db: handle.db,
    deps,
    commerce: createCommerce(deps),
    now: () => clock,
    setNow(d: Date) {
      clock = d;
    },
    advanceMinutes(min: number) {
      clock = new Date(clock.getTime() + min * 60_000);
    },
    async user(profile: Partial<ProfileInput> = {}): Promise<AuthUser> {
      const user = await createUserWithProfile(handle.db, {
        email: null,
        passwordHash: null,
        name: null,
        guestKind: "eval",
        profile: {
          city: "Bengaluru",
          diet: "nonveg",
          allergens: [],
          budget: 5000,
          ...profile,
        },
      });
      if (!user) throw new Error("test user not created");
      created.push(user.id);
      return user;
    },
    async close() {
      try {
        if (created.length > 0)
          await handle.db.delete(users).where(inArray(users.id, created));
      } finally {
        await handle.close();
      }
    },
  };
}

/** Awaits a promise that must fail with this error code. Returns the error message. */
export async function expectCode(
  promise: Promise<unknown>,
  code: string,
): Promise<string> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe(code);
    return (err as ApiError).message;
  }
  throw new Error(`expected ${code}, but the call succeeded`);
}
