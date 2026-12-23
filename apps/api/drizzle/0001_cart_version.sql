ALTER TABLE "carts" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "confirmations" ADD COLUMN "cart_version" integer DEFAULT 0 NOT NULL;