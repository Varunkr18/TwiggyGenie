-- Contract step: run only after the API that sets guest_kind is live (see 0003). Guests the old API made between
-- 0003 and that deploy have no guest_kind yet: unknown → demo. Then the CHECK, which also refuses a NULL kind.
UPDATE "users" SET "guest_kind" = 'demo' WHERE "is_eval_user" AND "guest_kind" IS NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_guest_kind_matches" CHECK (("users"."is_eval_user" AND "users"."guest_kind" IS NOT NULL AND "users"."guest_kind" IN ('eval', 'demo')) OR (NOT "users"."is_eval_user" AND "users"."guest_kind" IS NULL));
