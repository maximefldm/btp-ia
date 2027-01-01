CREATE TABLE "ad_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"headline" text NOT NULL,
	"body" text NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"photo_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"city" text,
	"latitude" double precision,
	"longitude" double precision,
	"radius_km" integer DEFAULT 25 NOT NULL,
	"budget_cents" integer DEFAULT 0 NOT NULL,
	"days" integer DEFAULT 14 NOT NULL,
	"landing_url" text,
	"published_url" text,
	"external" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"stats" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"stats_at" timestamp with time zone,
	"last_error" text,
	"approved_by" uuid,
	"launched_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prospect_touches" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "prospects" ADD COLUMN "ad_campaign_id" uuid;--> statement-breakpoint
CREATE INDEX "ad_campaigns_company_idx" ON "ad_campaigns" USING btree ("company_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "prospect_touches_ext_uq" ON "prospect_touches" USING btree ("company_id","external_id");--> statement-breakpoint
-- Table métier : isolation par entreprise, comme les autres.
ALTER TABLE "ad_campaigns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ad_campaigns" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "ad_campaigns" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "ad_campaigns" TO btp_app;
  END IF;
END $$;
