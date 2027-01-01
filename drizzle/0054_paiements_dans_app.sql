CREATE TABLE "payment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"parts" jsonb NOT NULL,
	"next" integer DEFAULT 1 NOT NULL,
	"next_on" date,
	"tries" integer DEFAULT 0 NOT NULL,
	"noticed" integer DEFAULT 0 NOT NULL,
	"customer_id" text,
	"payment_method_id" text,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "max_times" integer;--> statement-breakpoint
ALTER TABLE "online_payments" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
ALTER TABLE "online_payments" ADD COLUMN "method" text DEFAULT 'card' NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_settings" ADD COLUMN "max_times" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_settings" ADD COLUMN "klarna" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "deposit_percent" integer;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "signing_place" text;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "deposit_asked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_plans" ADD CONSTRAINT "payment_plans_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_plans_invoice_idx" ON "payment_plans" USING btree ("invoice_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_plans_active_uq" ON "payment_plans" USING btree ("invoice_id") WHERE status = 'active';--> statement-breakpoint
CREATE INDEX "payment_plans_due_idx" ON "payment_plans" USING btree ("next_on") WHERE status = 'active';
--> statement-breakpoint
-- Isolation par entreprise, règle en intervalle (D-053).
ALTER TABLE "payment_plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "payment_plans" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "payment_plans" USING (
  company_id >= CASE WHEN current_setting('app.system', true) = 'on' THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
  AND company_id <= CASE WHEN current_setting('app.system', true) = 'on' THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE nullif(current_setting('app.company_id', true), '')::uuid END
) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "payment_plans" TO btp_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "payment_plans" TO btp_app;
  END IF;
END $$;
