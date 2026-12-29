CREATE TABLE "company_websites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"content" jsonb NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"domain" text,
	"checkout_id" text,
	"paid_at" timestamp with time zone,
	"paid_ht_cents" integer,
	"paid_ttc_cents" integer,
	"payment_intent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_websites_company_id_unique" UNIQUE("company_id"),
	CONSTRAINT "company_websites_slug_unique" UNIQUE("slug"),
	CONSTRAINT "company_websites_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
-- Isolation par entreprise, règle en intervalle (D-053).
ALTER TABLE "company_websites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "company_websites" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "company_websites" USING (
  company_id >= CASE WHEN current_setting('app.system', true) = 'on' THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
  AND company_id <= CASE WHEN current_setting('app.system', true) = 'on' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "company_websites" TO btp_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "company_websites" TO btp_app;
  END IF;
END $$;
