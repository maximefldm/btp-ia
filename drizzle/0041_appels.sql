CREATE TABLE "calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"caller_membership_id" uuid NOT NULL,
	"callee_membership_id" uuid NOT NULL,
	"video" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'ringing' NOT NULL,
	"caller_device" uuid NOT NULL,
	"callee_device" uuid,
	"offer_rev" integer DEFAULT 0 NOT NULL,
	"offer_sdp" text,
	"answer_rev" integer DEFAULT 0 NOT NULL,
	"answer_sdp" text,
	"caller_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"callee_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "calls_caller_idx" ON "calls" USING btree ("caller_membership_id","created_at");--> statement-breakpoint
CREATE INDEX "calls_callee_idx" ON "calls" USING btree ("callee_membership_id","created_at");--> statement-breakpoint
CREATE INDEX "calls_live_idx" ON "calls" USING btree ("status","created_at") WHERE status in ('ringing', 'active');--> statement-breakpoint
-- Table métier : isolation par entreprise, comme les autres.
ALTER TABLE "calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "calls" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "calls" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "calls" TO btp_app;
  END IF;
END $$;
