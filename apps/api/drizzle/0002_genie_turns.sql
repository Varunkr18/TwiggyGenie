CREATE TABLE "genie_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"model" text,
	"input_tokens" integer,
	"cached_input_tokens" integer,
	"output_tokens" integer,
	"cost_usd" double precision,
	"tool_calls" integer,
	"latency_ms" integer,
	"error_code" text
);
--> statement-breakpoint
ALTER TABLE "genie_turns" ADD CONSTRAINT "genie_turns_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "genie_turns_user_id_created_at_idx" ON "genie_turns" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "genie_turns_created_at_idx" ON "genie_turns" USING btree ("created_at");