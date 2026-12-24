-- Expand step: a nullable column and a backfill, no CHECK, so the API deployed before guest_kind (it inserts guests
-- without the column) keeps working. The strict CHECK is 0004, run only after the API that sets guest_kind is live.
ALTER TABLE "users" ADD COLUMN "guest_kind" text;--> statement-breakpoint
-- Existing guests: both routes set only is_eval_user, and no stored fact proves a guest came from /api/eval/token
-- (scripts that call it write no genie_turns; demo guests may have no seeded orders). Unknown → demo.
UPDATE "users" SET "guest_kind" = 'demo' WHERE "is_eval_user" AND "guest_kind" IS NULL;
