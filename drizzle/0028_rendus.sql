CREATE TABLE "render_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"drawing_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"stops" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seconds" integer DEFAULT 0 NOT NULL,
	"cost_micros" integer NOT NULL,
	"token_hash" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "render_jobs" ADD CONSTRAINT "render_jobs_drawing_id_site_drawings_id_fk" FOREIGN KEY ("drawing_id") REFERENCES "public"."site_drawings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "render_jobs_drawing_idx" ON "render_jobs" USING btree ("company_id","drawing_id","created_at");--> statement-breakpoint
CREATE INDEX "render_jobs_created_idx" ON "render_jobs" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "render_jobs_token_uq" ON "render_jobs" USING btree ("token_hash");--> statement-breakpoint
-- Table métier : isolation par entreprise, comme les autres.
ALTER TABLE "render_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "render_jobs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "render_jobs" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "render_jobs" TO btp_app;
  END IF;
END $$;
