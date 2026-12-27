CREATE TABLE "lessons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid,
	"kind" text DEFAULT 'problem' NOT NULL,
	"title" text NOT NULL,
	"problem" text,
	"solution" text NOT NULL,
	"work_type" text,
	"source" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"rule" text NOT NULL,
	"key" text NOT NULL,
	"certainty" text NOT NULL,
	"severity" integer DEFAULT 2 NOT NULL,
	"title" text NOT NULL,
	"explanation" text NOT NULL,
	"proposal" text,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"estimate" jsonb,
	"need" text,
	"source" text DEFAULT 'rule' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"task_id" uuid,
	"quote_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"day" date NOT NULL,
	"progress" integer NOT NULL,
	"expected_progress" integer,
	"late_days" integer DEFAULT 0 NOT NULL,
	"minutes" integer DEFAULT 0 NOT NULL,
	"spent_cents" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "actions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_findings" ADD CONSTRAINT "site_findings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_snapshots" ADD CONSTRAINT "site_snapshots_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lessons_company_idx" ON "lessons" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "lessons_site_idx" ON "lessons" USING btree ("site_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_findings_key_uq" ON "site_findings" USING btree ("company_id","key");--> statement-breakpoint
CREATE INDEX "site_findings_site_idx" ON "site_findings" USING btree ("site_id","kind","status");--> statement-breakpoint
CREATE INDEX "site_findings_quote_idx" ON "site_findings" USING btree ("quote_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_snapshots_day_uq" ON "site_snapshots" USING btree ("site_id","day");--> statement-breakpoint
CREATE INDEX "site_snapshots_company_idx" ON "site_snapshots" USING btree ("company_id");
--> statement-breakpoint
-- Tables métier : isolation par entreprise, comme les autres.
ALTER TABLE "site_findings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "site_findings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "site_findings" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "site_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "site_snapshots" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "site_snapshots" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "lessons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lessons" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "lessons" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "site_findings" TO btp_app;
    ALTER POLICY tenant_isolation ON "site_snapshots" TO btp_app;
    ALTER POLICY tenant_isolation ON "lessons" TO btp_app;
  END IF;
END $$;
