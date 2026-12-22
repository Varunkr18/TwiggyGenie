// drizzle-kit is only used to GENERATE migrations (no database needed).
// They are applied by `db:migrate` (src/db/cli.ts), which uses our connection settings.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  strict: true,
});
