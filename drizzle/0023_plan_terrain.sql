CREATE TABLE "land_studies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid,
	"address" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"insee_code" text NOT NULL,
	"result" jsonb NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "progress_estimates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"percent" integer NOT NULL,
	"previous_percent" integer NOT NULL,
	"summary" text NOT NULL,
	"done_tasks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"document_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'suggested' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "takeoffs" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "plan_page" integer;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "plan_x" double precision;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "plan_y" double precision;--> statement-breakpoint
ALTER TABLE "land_studies" ADD CONSTRAINT "land_studies_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "progress_estimates" ADD CONSTRAINT "progress_estimates_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "land_studies_company_idx" ON "land_studies" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "land_studies_site_idx" ON "land_studies" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "progress_estimates_site_idx" ON "progress_estimates" USING btree ("site_id","created_at");--> statement-breakpoint
ALTER TABLE "site_defects" ADD CONSTRAINT "site_defects_plan_id_documents_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_defects_plan_idx" ON "site_defects" USING btree ("plan_id");--> statement-breakpoint
-- Isolation par entreprise, comme les autres tables métier.
ALTER TABLE "progress_estimates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "progress_estimates" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "progress_estimates" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "land_studies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "land_studies" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "land_studies" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "progress_estimates" TO btp_app;
    ALTER POLICY tenant_isolation ON "land_studies" TO btp_app;
  END IF;
END $$;
