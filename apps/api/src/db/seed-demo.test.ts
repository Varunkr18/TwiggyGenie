import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createPasswords } from "../auth/password.js";
import { connectTestDb } from "../test/db.js";
import { profiles, users } from "./schema.js";
import { DEMO_ACCOUNTS, demoPassword, seedDemoUsers } from "./seed-demo.js";

const handle = connectTestDb();
const { db } = handle;
// Test-only copies of the demo accounts: the real demo-*@twiggy.app rows (seeded for the README) are never touched.
const ACCOUNTS = DEMO_ACCOUNTS.map((a) => ({
  ...a,
  email: a.email.replace("@twiggy.app", `-${Date.now()}@test.local`),
}));
const emails = ACCOUNTS.map((a) => a.email);
const passwords = createPasswords(4);

afterAll(async () => {
  try {
    await db.delete(users).where(inArray(users.email, emails));
  } finally {
    await handle.close();
  }
});

describe("demoPassword", () => {
  it("needs DEMO_PASSWORD and the signup password rule, without echoing it", () => {
    expect(() => demoPassword({})).toThrow("DEMO_PASSWORD is not set");
    expect(() => demoPassword({ DEMO_PASSWORD: "short" })).toThrow(
      /DEMO_PASSWORD is not valid: password must be at least 8/,
    );
    expect(demoPassword({ DEMO_PASSWORD: "long-enough-1" })).toBe(
      "long-enough-1",
    );
  });
});

describe("seedDemoUsers", () => {
  it("creates the 3 accounts once with past orders; a second run adds none and resets name and password", async () => {
    await db.delete(users).where(inArray(users.email, emails));
    const first = await seedDemoUsers(db, "first-password-1", passwords, ACCOUNTS);
    expect(first).toMatchObject({ created: 3, updated: 0 });
    // At least the two "usual" orders per account.
    expect(first.pastOrders).toBeGreaterThanOrEqual(6);
    await db
      .update(users)
      .set({ name: "Old name" })
      .where(eq(users.email, emails[0]!));
    expect(
      await seedDemoUsers(db, "second-password-2", passwords, ACCOUNTS),
    ).toEqual({
      created: 0,
      updated: 3,
      pastOrders: 0,
    });

    const rows = await db
      .select({
        email: users.email,
        name: users.name,
        hash: users.passwordHash,
        isEval: users.isEvalUser,
        diet: profiles.diet,
        city: profiles.city,
        allergens: profiles.allergens,
        budget: profiles.budget,
      })
      .from(users)
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .where(inArray(users.email, emails));
    expect(rows).toHaveLength(3);
    const veg = rows.find((r) => r.email === emails[0])!;
    expect(veg).toMatchObject({
      name: "Asha",
      isEval: false,
      diet: "veg",
      city: "Bengaluru",
      allergens: ["peanut"],
      budget: 500,
    });
    expect(await passwords.verify("second-password-2", veg.hash)).toBe(true);
    expect(await passwords.verify("first-password-1", veg.hash)).toBe(false);
  });
});
