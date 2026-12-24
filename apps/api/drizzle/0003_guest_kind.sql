ALTER TABLE "users" ADD COLUMN "guest_kind" text;--> statement-breakpoint
-- Existing guests: both routes set only is_eval_user, and no stored fact proves a guest came from /api/eval/token
-- (scripts that call it write no genie_turns; demo guests may have no seeded orders). Unknown → demo.
UPDATE "users" SET "guest_kind" = 'demo' WHERE "is_eval_user";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_guest_kind_matches" CHECK (("users"."is_eval_user" AND "users"."guest_kind" IS NOT NULL AND "users"."guest_kind" IN ('eval', 'demo')) OR (NOT "users"."is_eval_user" AND "users"."guest_kind" IS NULL));
