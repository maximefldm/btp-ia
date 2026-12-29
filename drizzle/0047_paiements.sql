CREATE TABLE "online_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"checkout_id" text NOT NULL,
	"payment_intent" text,
	"amount_cents" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"excess_cents" integer DEFAULT 0 NOT NULL,
	"refunded_cents" integer DEFAULT 0 NOT NULL,
	"dispute" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "online_payments_checkout_id_unique" UNIQUE("checkout_id")
);
--> statement-breakpoint
CREATE TABLE "payment_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"account_id" text,
	"ready" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"max_card_cents" integer,
	"logo" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_settings_company_id_unique" UNIQUE("company_id"),
	CONSTRAINT "payment_settings_account_id_unique" UNIQUE("account_id")
);
--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "online_payments_invoice_idx" ON "online_payments" USING btree ("invoice_id","created_at");--> statement-breakpoint
CREATE INDEX "online_payments_open_idx" ON "online_payments" USING btree ("created_at") WHERE status in ('open', 'processing');
--> statement-breakpoint
-- Isolation par entreprise, règle en intervalle (D-053).
ALTER TABLE "payment_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "payment_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "payment_settings" USING (
  company_id >= CASE WHEN current_setting('app.system', true) = 'on' THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
  AND company_id <= CASE WHEN current_setting('app.system', true) = 'on' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "online_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "online_payments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "online_payments" USING (
  company_id >= CASE WHEN current_setting('app.system', true) = 'on' THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
  AND company_id <= CASE WHEN current_setting('app.system', true) = 'on' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "payment_settings" TO btp_app;
    ALTER POLICY tenant_isolation ON "online_payments" TO btp_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "payment_settings", "online_payments" TO btp_app;
  END IF;
END $$;--> statement-breakpoint
-- Prix validés par FLORENCE (21/12/2026). Une formule déjà modifiée dans l'administration n'est pas touchée.
UPDATE "plans" SET "name" = 'Artisan et TPE', "price_monthly_cents" = 15000, "max_users" = 10, "updated_at" = now() WHERE "code" = 'essentiel' AND "price_monthly_cents" = 4900;--> statement-breakpoint
UPDATE "plans" SET "name" = 'PME', "price_monthly_cents" = 49000, "max_users" = 50, "updated_at" = now() WHERE "code" = 'pro' AND "price_monthly_cents" = 12900;--> statement-breakpoint
UPDATE "plans" SET "name" = 'Groupe', "price_monthly_cents" = 150000, "features" = "features" || '{"quote": true}', "updated_at" = now() WHERE "code" = 'entreprise' AND "price_monthly_cents" = 34900;
