ALTER TABLE "documents" ADD COLUMN "preview_key" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "thumb_key" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "width" integer;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "height" integer;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "duration_s" integer;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "original_pending" boolean DEFAULT false NOT NULL;