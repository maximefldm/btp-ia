CREATE TABLE "job_ads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"buyer" text,
	"department" text,
	"url" text,
	"published_at" timestamp with time zone,
	"deadline_at" timestamp with time zone,
	"matched" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"reply_to" text,
	"inbox_message_id" uuid,
	"prospect_id" uuid,
	"reply" text,
	"auto" boolean DEFAULT false NOT NULL,
	"answered_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "job_ads_ext_uq" ON "job_ads" USING btree ("company_id","external_id");--> statement-breakpoint
CREATE INDEX "job_ads_company_idx" ON "job_ads" USING btree ("company_id","status");--> statement-breakpoint
-- Table métier : isolation par entreprise, comme les autres.
ALTER TABLE "job_ads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "job_ads" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "job_ads" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "job_ads" TO btp_app;
  END IF;
END $$;
