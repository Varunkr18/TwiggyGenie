import { loadEnv } from "../env.js";
import { databaseKey, directUrl } from "./connection.js";

/**
 * The test database URL, checked to be safe to wipe.
 * Refuses if TEST_DATABASE_URL is missing, or points at the same database as DATABASE_URL or
 * DATABASE_URL_UNPOOLED (pooled and direct Neon hosts count as the same database).
 */
export function safeTestDatabaseUrl(): string {
  loadEnv();
  const test = process.env.TEST_DATABASE_URL;
  if (!test) {
    throw new Error(
      "Refusing to run: TEST_DATABASE_URL is not set. Tests and db:reset wipe tables, so they only run " +
        "against a separate test database (a Neon test branch, or the CI Postgres service).",
    );
  }
  for (const name of ["DATABASE_URL", "DATABASE_URL_UNPOOLED"] as const) {
    const other = process.env[name];
    if (other && (other === test || databaseKey(other) === databaseKey(test))) {
      throw new Error(
        `Refusing to run: TEST_DATABASE_URL points at the same database as ${name}.`,
      );
    }
  }
  return test;
}

export type Target = "main" | "test";

/** The URL admin scripts (migrate, seed, reset) use: always a direct connection, never the pooler. */
export function adminUrl(target: Target): string {
  loadEnv();
  if (target === "test") return directUrl(safeTestDatabaseUrl());
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url)
    throw new Error(
      "DATABASE_URL_UNPOOLED is not set. Add the Neon direct connection string to .env.",
    );
  return url;
}
