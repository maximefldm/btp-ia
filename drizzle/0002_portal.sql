ALTER TABLE "invitations" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "signed_by_name" text;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "signature_meta" jsonb;