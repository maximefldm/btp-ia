CREATE TABLE "social_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid,
	"body" text DEFAULT '' NOT NULL,
	"photo_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"photos_allowed" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"created_by" uuid,
	"approved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"network" text NOT NULL,
	"body" text,
	"auto" boolean DEFAULT false NOT NULL,
	"account_id" text,
	"account_name" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"retry_at" timestamp with time zone,
	"external_id" text,
	"url" text,
	"last_error" text,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_targets" ADD CONSTRAINT "social_targets_post_id_social_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."social_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_posts_list_idx" ON "social_posts" USING btree ("company_id","status","scheduled_at");--> statement-breakpoint
CREATE UNIQUE INDEX "social_targets_network_uq" ON "social_targets" USING btree ("post_id","network");--> statement-breakpoint
CREATE INDEX "social_targets_status_idx" ON "social_targets" USING btree ("company_id","status");--> statement-breakpoint
-- Tables métier : isolation par entreprise, règle en intervalle (voir 0044).
ALTER TABLE "social_posts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "social_posts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "social_posts" USING (
  company_id >= CASE WHEN current_setting('app.system', true) = 'on' THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
  AND company_id <= CASE WHEN current_setting('app.system', true) = 'on' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "social_targets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "social_targets" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "social_targets" USING (
  company_id >= CASE WHEN current_setting('app.system', true) = 'on' THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
  AND company_id <= CASE WHEN current_setting('app.system', true) = 'on' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "social_posts" TO btp_app;
    ALTER POLICY tenant_isolation ON "social_targets" TO btp_app;
  END IF;
END $$;
