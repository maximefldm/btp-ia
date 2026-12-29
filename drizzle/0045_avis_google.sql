CREATE TABLE "google_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"location" text NOT NULL,
	"review_id" text NOT NULL,
	"author" text,
	"rating" integer NOT NULL,
	"comment" text,
	"url" text,
	"posted_at" timestamp with time zone NOT NULL,
	"reply" text,
	"reply_at" timestamp with time zone,
	"reply_state" text,
	"edited" boolean DEFAULT false NOT NULL,
	"draft" text,
	"draft_tries" integer DEFAULT 0 NOT NULL,
	"attention" text,
	"status" text DEFAULT 'new' NOT NULL,
	"auto" boolean DEFAULT false NOT NULL,
	"last_error" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "google_reviews_ext_uq" ON "google_reviews" USING btree ("company_id","review_id");--> statement-breakpoint
CREATE INDEX "google_reviews_list_idx" ON "google_reviews" USING btree ("company_id","status","posted_at");--> statement-breakpoint
-- Table métier : isolation par entreprise, règle en intervalle (voir 0044).
ALTER TABLE "google_reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "google_reviews" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "google_reviews" USING (
  company_id >= CASE WHEN current_setting('app.system', true) = 'on' THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
  AND company_id <= CASE WHEN current_setting('app.system', true) = 'on' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "google_reviews" TO btp_app;
  END IF;
END $$;
