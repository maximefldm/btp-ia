CREATE TABLE "connect_sales" (
	"checkout_id" text PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"buyer" text NOT NULL,
	"product_key" text NOT NULL,
	"product_name" text NOT NULL,
	"quantity" integer NOT NULL,
	"sold_ht_cents" integer NOT NULL,
	"paid_ttc_cents" integer NOT NULL,
	"payment_intent" text,
	"seller" text,
	"expected_ht_cents" integer,
	"bought_ht_cents" integer,
	"supplier_ref" text,
	"refund_due" boolean DEFAULT false NOT NULL,
	"paid_at" timestamp with time zone DEFAULT now() NOT NULL,
	"bought_at" timestamp with time zone,
	"refunded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "connect_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"margin_bp" integer DEFAULT 1500 NOT NULL,
	"sales_open" boolean DEFAULT false NOT NULL,
	"seller_name" text,
	"seller_siret" text,
	"seller_vat" text,
	"terms_url" text,
	"tax_rate_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connect_offers" ADD COLUMN "resale_ok" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "connect_offers" ADD COLUMN "margin_bp" integer;--> statement-breakpoint
ALTER TABLE "connect_orders" ADD COLUMN "unit_ht_cents" integer;--> statement-breakpoint
ALTER TABLE "connect_orders" ADD COLUMN "checkout_id" text;--> statement-breakpoint
ALTER TABLE "connect_orders" ADD COLUMN "delivery_address" text;--> statement-breakpoint
ALTER TABLE "connect_orders" ADD COLUMN "delivery_phone" text;--> statement-breakpoint
ALTER TABLE "connect_orders" ADD COLUMN "tracking" text;--> statement-breakpoint
ALTER TABLE "connect_orders" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "connect_sales_order_idx" ON "connect_sales" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "connect_sales_paid_idx" ON "connect_sales" USING btree ("paid_at");--> statement-breakpoint
-- Fournisseur, prix d'achat, marge et ventes : la plateforme seule, jamais une entreprise.
DROP POLICY IF EXISTS offers_read ON "connect_offers";--> statement-breakpoint
ALTER TABLE "connect_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connect_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_only ON "connect_settings" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
ALTER TABLE "connect_sales" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connect_sales" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_only ON "connect_sales" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY platform_only ON "connect_settings" TO btp_app;
    ALTER POLICY platform_only ON "connect_sales" TO btp_app;
  END IF;
END $$;
