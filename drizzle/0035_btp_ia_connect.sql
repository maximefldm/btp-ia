CREATE TABLE "connect_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"product_key" text,
	"serial" text,
	"status" text DEFAULT 'active' NOT NULL,
	"token_hash" text,
	"token_at" timestamp with time zone,
	"hub_id" uuid,
	"external_id" text,
	"site_id" uuid,
	"worker_id" uuid,
	"stock_item_id" uuid,
	"order_id" uuid,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_seen_at" timestamp with time zone,
	"last_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"battery" integer,
	"latitude" double precision,
	"longitude" double precision,
	"position_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "connect_offers" (
	"product_key" text PRIMARY KEY NOT NULL,
	"seller" text NOT NULL,
	"url" text NOT NULL,
	"price_cents" integer,
	"vat" text,
	"availability" text NOT NULL,
	"partner" boolean DEFAULT false NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"checked_on" date NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connect_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"product_key" text NOT NULL,
	"product_name" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"site_id" uuid,
	"reason" text,
	"status" text DEFAULT 'requested' NOT NULL,
	"seller" text,
	"paid_ht_cents" integer,
	"expense_id" uuid,
	"requested_by" uuid NOT NULL,
	"decided_by" uuid,
	"ordered_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connect_readings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"device_id" uuid,
	"site_id" uuid,
	"kind" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"label" text,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"document_id" uuid,
	"key" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connect_devices" ADD CONSTRAINT "connect_devices_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_devices" ADD CONSTRAINT "connect_devices_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_devices" ADD CONSTRAINT "connect_devices_stock_item_id_stock_items_id_fk" FOREIGN KEY ("stock_item_id") REFERENCES "public"."stock_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_orders" ADD CONSTRAINT "connect_orders_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_readings" ADD CONSTRAINT "connect_readings_device_id_connect_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."connect_devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_readings" ADD CONSTRAINT "connect_readings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_readings" ADD CONSTRAINT "connect_readings_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connect_devices_company_idx" ON "connect_devices" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "connect_devices_site_idx" ON "connect_devices" USING btree ("site_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connect_devices_token_uq" ON "connect_devices" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "connect_devices_external_uq" ON "connect_devices" USING btree ("company_id","hub_id","external_id");--> statement-breakpoint
CREATE INDEX "connect_orders_company_idx" ON "connect_orders" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "connect_orders_product_idx" ON "connect_orders" USING btree ("product_key","status");--> statement-breakpoint
CREATE INDEX "connect_readings_device_idx" ON "connect_readings" USING btree ("device_id","at");--> statement-breakpoint
CREATE INDEX "connect_readings_site_idx" ON "connect_readings" USING btree ("site_id","kind","at");--> statement-breakpoint
CREATE UNIQUE INDEX "connect_readings_key_uq" ON "connect_readings" USING btree ("company_id","key");--> statement-breakpoint
ALTER TABLE "connect_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connect_devices" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "connect_devices" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "connect_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connect_orders" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "connect_orders" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "connect_readings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connect_readings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "connect_readings" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Offres du catalogue : lues par toutes les entreprises, modifiées par l'administration seule.
ALTER TABLE "connect_offers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connect_offers" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY offers_read ON "connect_offers" FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY offers_write ON "connect_offers" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "connect_devices" TO btp_app;
    ALTER POLICY tenant_isolation ON "connect_orders" TO btp_app;
    ALTER POLICY tenant_isolation ON "connect_readings" TO btp_app;
    ALTER POLICY offers_read ON "connect_offers" TO btp_app;
    ALTER POLICY offers_write ON "connect_offers" TO btp_app;
  END IF;
END $$;
