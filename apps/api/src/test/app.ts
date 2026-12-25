import { inArray } from "drizzle-orm";
import jwt from "jsonwebtoken";
import { type AppDeps, createApp } from "../create-app.js";
import { users } from "../db/schema.js";
import { connectTestDb } from "./db.js";

/** Test-only signing secret (never the .env JWT_SECRET). */
export const TEST_JWT_SECRET = "test-only-jwt-secret-0123456789abcdef";
export const TEST_WEB_ORIGIN = "http://localhost:3000";

/**
 * An app wired to the test database. Records every user a test creates so afterAll can delete them.
 * Use: const t = testApp(); afterAll(() => t.close());
 */
export function testApp(overrides: Partial<AppDeps> = {}) {
  const handle = connectTestDb();
  const created = new Set<string>();
  const app = createApp({
    getDb: () => handle.db,
    jwtSecret: TEST_JWT_SECRET,
    webOrigin: TEST_WEB_ORIGIN,
    bcryptCost: 4,
    rateLimits: {
      signup: { windowMs: 60_000, limit: 10_000 },
      login: { windowMs: 60_000, limit: 10_000 },
    },
    ...overrides,
  });
  return {
    app,
    db: handle.db,
    pool: handle.pool,
    /** Remember a user id (from a signup response or a token's sub) for cleanup. */
    track(idOrToken: string): string {
      const decoded = idOrToken.includes(".") ? jwt.decode(idOrToken) : null;
      const id =
        decoded && typeof decoded === "object" && decoded.sub
          ? decoded.sub
          : idOrToken;
      created.add(id);
      return id;
    },
    async close() {
      try {
        if (created.size > 0)
          await handle.db.delete(users).where(inArray(users.id, [...created]));
      } finally {
        await handle.close();
      }
    },
  };
}

let counter = 0;
/** A unique test email (prefixed so stray rows are easy to find). */
export function testEmail(): string {
  counter += 1;
  return `m2-${Date.now()}-${counter}-${Math.random().toString(36).slice(2, 8)}@test.local`;
}
