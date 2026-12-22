CREATE TABLE "contact_permissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"address_hash" text NOT NULL,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "cost_micros" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "domain_events" ADD COLUMN "automation_chain" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "prospects" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prospects" ADD COLUMN "consent_source" text;--> statement-breakpoint
CREATE UNIQUE INDEX "contact_permissions_uq" ON "contact_permissions" USING btree ("company_id","channel","address_hash");--> statement-breakpoint
CREATE INDEX "ai_usage_created_idx" ON "ai_usage" USING btree ("created_at");
--> statement-breakpoint
-- Table métier : isolation par entreprise, comme les autres.
ALTER TABLE "contact_permissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contact_permissions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "contact_permissions" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint

-- Tables à company_id restées ouvertes à tout le rôle applicatif : bornées elles aussi à l'entreprise.
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS app_access ON "audit_logs";--> statement-breakpoint
CREATE POLICY tenant_isolation ON "audit_logs" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS app_access ON "subscriptions";--> statement-breakpoint
CREATE POLICY tenant_isolation ON "subscriptions" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "support_tickets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_tickets" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS app_access ON "support_tickets";--> statement-breakpoint
CREATE POLICY tenant_isolation ON "support_tickets" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "support_access_grants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_access_grants" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS app_access ON "support_access_grants";--> statement-breakpoint
CREATE POLICY tenant_isolation ON "support_access_grants" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Les messages n'ont pas de company_id : ils suivent la visibilité de leur ticket.
ALTER TABLE "support_ticket_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_ticket_messages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS app_access ON "support_ticket_messages";--> statement-breakpoint
CREATE POLICY tenant_isolation ON "support_ticket_messages" USING (current_setting('app.system', true) = 'on' OR EXISTS (SELECT 1 FROM "support_tickets" t WHERE t.id = ticket_id)) WITH CHECK (current_setting('app.system', true) = 'on' OR EXISTS (SELECT 1 FROM "support_tickets" t WHERE t.id = ticket_id));--> statement-breakpoint

-- Sur Supabase, les règles ne valent que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
DECLARE r record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    FOR r IN SELECT tablename FROM pg_policies WHERE schemaname = 'public' AND policyname = 'tenant_isolation' LOOP
      EXECUTE format('ALTER POLICY tenant_isolation ON public.%I TO btp_app', r.tablename);
    END LOOP;
  END IF;
END $$;--> statement-breakpoint

-- Fonctions des déclencheurs : chemin de recherche figé (recommandation de l'audit Supabase).
ALTER FUNCTION audit_append_only() SET search_path = pg_catalog, public;--> statement-breakpoint
ALTER FUNCTION protect_issued_invoice() SET search_path = pg_catalog, public;--> statement-breakpoint
ALTER FUNCTION protect_issued_invoice_delete() SET search_path = pg_catalog, public;--> statement-breakpoint
ALTER FUNCTION protect_issued_invoice_lines() SET search_path = pg_catalog, public;
