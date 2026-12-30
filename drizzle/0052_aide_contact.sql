ALTER TABLE "support_tickets" ADD COLUMN "kind" text DEFAULT 'question' NOT NULL;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD COLUMN "context" text;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD COLUMN "file_key" text;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD COLUMN "file_mime" text;--> statement-breakpoint
ALTER TABLE "connect_settings" ADD COLUMN "contact_email" text;