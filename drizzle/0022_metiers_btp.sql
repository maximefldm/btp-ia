CREATE TABLE "takeoffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid,
	"name" text NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"quote_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "site_defects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"document_id" uuid,
	"title" text NOT NULL,
	"description" text,
	"location" text,
	"severity" integer DEFAULT 2 NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"x" double precision,
	"y" double precision,
	"due_date" date,
	"task_id" uuid,
	"fixed_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"verified_by" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "variant_group_id" uuid;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "variant_label" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "inspected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "takeoffs" ADD CONSTRAINT "takeoffs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_defects" ADD CONSTRAINT "site_defects_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_defects" ADD CONSTRAINT "site_defects_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "takeoffs_company_idx" ON "takeoffs" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "site_defects_site_idx" ON "site_defects" USING btree ("site_id","status");--> statement-breakpoint
CREATE INDEX "site_defects_doc_idx" ON "site_defects" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "site_defects_task_idx" ON "site_defects" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "quotes_variant_idx" ON "quotes" USING btree ("variant_group_id");--> statement-breakpoint
-- Tables métier : isolation par entreprise, comme les autres.
ALTER TABLE "takeoffs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "takeoffs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "takeoffs" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "site_defects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "site_defects" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "site_defects" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "takeoffs" TO btp_app;
    ALTER POLICY tenant_isolation ON "site_defects" TO btp_app;
  END IF;
END $$;
