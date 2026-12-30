ALTER TABLE "users" ADD COLUMN "email_to_confirm" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_code_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_code_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_code_tries" integer DEFAULT 0 NOT NULL;