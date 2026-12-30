ALTER TABLE "invitations" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "worker_id" uuid;--> statement-breakpoint
ALTER TABLE "workers" ADD COLUMN "contract" text;
