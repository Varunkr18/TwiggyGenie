// The named demo accounts for the README "test logins". Idempotent: a missing account is created; an existing
// one keeps its profile, cart and orders and only gets its password set to DEMO_PASSWORD again.
import type { ProfileInput } from "@twiggy/shared";
import { eq } from "drizzle-orm";
import { passwordProblem, type Passwords } from "../auth/password.js";
import { createUserWithProfile } from "../users/service.js";
import type { Db } from "./index.js";
import { users } from "./schema.js";

export interface DemoAccount {
  email: string;
  name: string;
  profile: ProfileInput;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    email: "demo-veg@twiggy.app",
    name: "Demo Veg",
    profile: {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    },
  },
  {
    email: "demo-jain@twiggy.app",
    name: "Demo Jain",
    profile: {
      diet: "jain",
      allergens: ["gluten"],
      city: "Mumbai",
      budget: 400,
    },
  },
  {
    email: "demo-nonveg@twiggy.app",
    name: "Demo Nonveg",
    profile: {
      diet: "nonveg",
      allergens: ["shellfish"],
      city: "Hyderabad",
      budget: 800,
    },
  },
];

/** Reads DEMO_PASSWORD and checks it against the signup rule. Errors never include the value. */
export function demoPassword(env: Record<string, string | undefined>): string {
  const password = env.DEMO_PASSWORD;
  if (!password)
    throw new Error(
      "DEMO_PASSWORD is not set. Add it to .env (see .env.example).",
    );
  const problem = passwordProblem(password);
  if (problem) throw new Error(`DEMO_PASSWORD is not valid: ${problem}`);
  return password;
}

export async function seedDemoUsers(
  db: Db,
  password: string,
  passwords: Passwords,
  accounts: readonly DemoAccount[] = DEMO_ACCOUNTS,
): Promise<{ created: number; updated: number }> {
  const hash = await passwords.hash(password);
  let created = 0;
  let updated = 0;
  for (const account of accounts) {
    const user = await createUserWithProfile(db, {
      email: account.email,
      passwordHash: hash,
      name: account.name,
      isEvalUser: false,
      profile: account.profile,
    });
    if (user) {
      created += 1;
      continue;
    }
    await db
      .update(users)
      .set({ passwordHash: hash })
      .where(eq(users.email, account.email));
    updated += 1;
  }
  return { created, updated };
}
