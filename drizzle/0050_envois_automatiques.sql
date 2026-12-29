CREATE TABLE "auto_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"channel" text DEFAULT 'email' NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"recipient" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "remind_client" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "client_updates" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "automatic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "auto_messages_key_uq" ON "auto_messages" USING btree ("company_id","key");--> statement-breakpoint
CREATE INDEX "auto_messages_list_idx" ON "auto_messages" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "auto_messages_entity_idx" ON "auto_messages" USING btree ("entity_id","created_at");--> statement-breakpoint
-- Isolation par entreprise, règle en intervalle (D-053).
ALTER TABLE "auto_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auto_messages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "auto_messages" USING (
  company_id >= CASE WHEN current_setting('app.system', true) = 'on' THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
  AND company_id <= CASE WHEN current_setting('app.system', true) = 'on' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "auto_messages" TO btp_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "auto_messages" TO btp_app;
  END IF;
END $$;
