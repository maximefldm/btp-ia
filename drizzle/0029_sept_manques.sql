ALTER TABLE "absences" ADD COLUMN "decided_by" uuid;--> statement-breakpoint
ALTER TABLE "absences" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "absences" ADD COLUMN "decision_note" text;--> statement-breakpoint
ALTER TABLE "absences" ADD COLUMN "proof_key" text;--> statement-breakpoint
ALTER TABLE "absences" ADD COLUMN "proof_name" text;--> statement-breakpoint
ALTER TABLE "absences" ADD COLUMN "proof_mime" text;--> statement-breakpoint
ALTER TABLE "absences" ADD COLUMN "proof_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "document_comments" ADD COLUMN "visibility" text DEFAULT 'internal' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "cost_cents" integer;--> statement-breakpoint
-- Commentaires déjà écrits : ceux des clients et sous-traitants restent partagés, ceux de l'équipe deviennent internes.
SELECT set_config('app.system', 'on', true);--> statement-breakpoint
UPDATE "document_comments" c SET "visibility" = 'shared' FROM "memberships" m WHERE m."user_id" = c."user_id" AND m."company_id" = c."company_id" AND m."role" IN ('client', 'subcontractor');--> statement-breakpoint
-- Arrêts déjà enregistrés : considérés comme vus.
UPDATE "absences" SET "decided_at" = "created_at" WHERE "type" = 'sick';--> statement-breakpoint
SELECT set_config('app.system', 'off', true);
