CREATE TABLE "dispute_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"dispute_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"nature" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"title" text NOT NULL,
	"excerpt" text,
	"note" text,
	"entity_type" text,
	"entity_id" uuid,
	"href" text,
	"author" text,
	"hash" text NOT NULL,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"site_id" uuid,
	"client_id" uuid,
	"title" text NOT NULL,
	"subject" text,
	"from_date" date,
	"to_date" date,
	"status" text DEFAULT 'open' NOT NULL,
	"summary" text,
	"summary_at" timestamp with time zone,
	"summary_by" text,
	"outcome" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "installed_equipment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"model" text,
	"serial" text,
	"place" text,
	"supplier_id" uuid,
	"installed_on" date,
	"warranty_months" integer,
	"maintenance" text,
	"notice_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "material_surplus" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid,
	"stock_item_id" uuid,
	"label" text NOT NULL,
	"unit" text DEFAULT 'u' NOT NULL,
	"quantity" double precision NOT NULL,
	"remaining" double precision NOT NULL,
	"unit_cost_cents" integer,
	"condition" text DEFAULT 'new' NOT NULL,
	"place" text,
	"document_id" uuid,
	"status" text DEFAULT 'available' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photo_comparisons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"zone_id" uuid,
	"kind" text NOT NULL,
	"photo_ids" jsonb NOT NULL,
	"reference_id" uuid,
	"instruction" text,
	"summary" text NOT NULL,
	"unsure" text,
	"points" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "regulation_follows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"regulation_id" uuid NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"responsible_id" uuid,
	"task_id" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "regulations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"action" text,
	"reference" text,
	"source_name" text NOT NULL,
	"source_url" text NOT NULL,
	"published_on" date,
	"effective_on" date,
	"checked_on" date NOT NULL,
	"importance" integer DEFAULT 2 NOT NULL,
	"topics" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"trades" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"origin" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regulations_key_uq" UNIQUE NULLS NOT DISTINCT("company_id","key")
);
--> statement-breakpoint
CREATE TABLE "risks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid,
	"key" text NOT NULL,
	"rule" text NOT NULL,
	"certainty" text NOT NULL,
	"level" integer NOT NULL,
	"title" text NOT NULL,
	"explanation" text NOT NULL,
	"data" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"proposal" text,
	"expected_on" date,
	"need" text,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"task_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_handovers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"reception_on" date,
	"reception_reserves" boolean DEFAULT false NOT NULL,
	"intro" text,
	"excluded" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"not_needed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"document_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"token_hash" text,
	"expires_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"delivered_by" uuid,
	"recipient_name" text,
	"recipient_email" text,
	"pdf_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"name" text NOT NULL,
	"expected" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "supplier_comparisons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid,
	"title" text NOT NULL,
	"needed_on" date,
	"needs" jsonb NOT NULL,
	"weights" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"recommended_id" uuid,
	"chosen_id" uuid,
	"chosen_why" text,
	"chosen_by" uuid,
	"chosen_at" timestamp with time zone,
	"purchase_order_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"purchase_order_id" uuid,
	"quality" integer NOT NULL,
	"service" integer,
	"comment" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "surplus_moves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"surplus_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"to_site_id" uuid,
	"quantity" double precision NOT NULL,
	"saved_cents" integer,
	"status" text DEFAULT 'done' NOT NULL,
	"note" text,
	"created_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "waste_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"category" text NOT NULL,
	"quantity" double precision NOT NULL,
	"unit" text NOT NULL,
	"outcome" text DEFAULT 'unknown' NOT NULL,
	"destination" text,
	"cost_cents" integer,
	"removed_on" date NOT NULL,
	"document_id" uuid,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "supplier_prices" ADD COLUMN "availability" text;--> statement-breakpoint
ALTER TABLE "supplier_prices" ADD COLUMN "available_quantity" double precision;--> statement-breakpoint
ALTER TABLE "supplier_prices" ADD COLUMN "lead_days" integer;--> statement-breakpoint
ALTER TABLE "supplier_prices" ADD COLUMN "source" text DEFAULT 'import' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "zone_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "taken_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "kind" text DEFAULT 'defect' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "confidence" text;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "reference_id" uuid;--> statement-breakpoint
ALTER TABLE "site_defects" ADD COLUMN "zone_id" uuid;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "transport_cents" integer;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "free_shipping_cents" integer;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "min_order_cents" integer;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "payment_days" integer;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "terms" text;--> statement-breakpoint
ALTER TABLE "dispute_items" ADD CONSTRAINT "dispute_items_dispute_id_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."disputes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installed_equipment" ADD CONSTRAINT "installed_equipment_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_surplus" ADD CONSTRAINT "material_surplus_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_comparisons" ADD CONSTRAINT "photo_comparisons_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_comparisons" ADD CONSTRAINT "photo_comparisons_zone_id_site_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."site_zones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regulation_follows" ADD CONSTRAINT "regulation_follows_regulation_id_regulations_id_fk" FOREIGN KEY ("regulation_id") REFERENCES "public"."regulations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risks" ADD CONSTRAINT "risks_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_handovers" ADD CONSTRAINT "site_handovers_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_zones" ADD CONSTRAINT "site_zones_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_comparisons" ADD CONSTRAINT "supplier_comparisons_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surplus_moves" ADD CONSTRAINT "surplus_moves_surplus_id_material_surplus_id_fk" FOREIGN KEY ("surplus_id") REFERENCES "public"."material_surplus"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surplus_moves" ADD CONSTRAINT "surplus_moves_to_site_id_sites_id_fk" FOREIGN KEY ("to_site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_records" ADD CONSTRAINT "waste_records_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dispute_items_dispute_idx" ON "dispute_items" USING btree ("dispute_id","at");--> statement-breakpoint
CREATE INDEX "dispute_items_company_idx" ON "dispute_items" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dispute_items_source_uq" ON "dispute_items" USING btree ("dispute_id","entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "disputes_number_uq" ON "disputes" USING btree ("company_id","number");--> statement-breakpoint
CREATE INDEX "disputes_site_idx" ON "disputes" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "installed_equipment_site_idx" ON "installed_equipment" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "installed_equipment_company_idx" ON "installed_equipment" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "material_surplus_company_idx" ON "material_surplus" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "material_surplus_site_idx" ON "material_surplus" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "photo_comparisons_site_idx" ON "photo_comparisons" USING btree ("site_id","created_at");--> statement-breakpoint
CREATE INDEX "photo_comparisons_zone_idx" ON "photo_comparisons" USING btree ("zone_id");--> statement-breakpoint
CREATE INDEX "photo_comparisons_company_idx" ON "photo_comparisons" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "regulation_follows_uq" ON "regulation_follows" USING btree ("company_id","regulation_id");--> statement-breakpoint
CREATE INDEX "regulation_follows_reg_idx" ON "regulation_follows" USING btree ("regulation_id");--> statement-breakpoint
CREATE INDEX "regulations_date_idx" ON "regulations" USING btree ("published_on");--> statement-breakpoint
CREATE UNIQUE INDEX "risks_key_uq" ON "risks" USING btree ("company_id","key");--> statement-breakpoint
CREATE INDEX "risks_open_idx" ON "risks" USING btree ("company_id","status","level");--> statement-breakpoint
CREATE INDEX "risks_site_idx" ON "risks" USING btree ("site_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_handovers_site_uq" ON "site_handovers" USING btree ("site_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_handovers_token_uq" ON "site_handovers" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "site_handovers_company_idx" ON "site_handovers" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "site_zones_site_idx" ON "site_zones" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "site_zones_company_idx" ON "site_zones" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "supplier_comparisons_company_idx" ON "supplier_comparisons" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "supplier_comparisons_site_idx" ON "supplier_comparisons" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "supplier_reviews_supplier_idx" ON "supplier_reviews" USING btree ("company_id","supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_reviews_order_uq" ON "supplier_reviews" USING btree ("purchase_order_id","created_by");--> statement-breakpoint
CREATE INDEX "surplus_moves_surplus_idx" ON "surplus_moves" USING btree ("surplus_id");--> statement-breakpoint
CREATE INDEX "surplus_moves_company_idx" ON "surplus_moves" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "surplus_moves_site_idx" ON "surplus_moves" USING btree ("to_site_id");--> statement-breakpoint
CREATE INDEX "waste_records_site_idx" ON "waste_records" USING btree ("site_id","removed_on");--> statement-breakpoint
CREATE INDEX "waste_records_company_idx" ON "waste_records" USING btree ("company_id","removed_on");--> statement-breakpoint
CREATE INDEX "documents_zone_idx" ON "documents" USING btree ("zone_id");--> statement-breakpoint
ALTER TABLE "dispute_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "dispute_items" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "dispute_items" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "disputes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "disputes" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "disputes" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "installed_equipment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "installed_equipment" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "installed_equipment" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "material_surplus" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "material_surplus" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "material_surplus" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "photo_comparisons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "photo_comparisons" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "photo_comparisons" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "regulation_follows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "regulation_follows" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "regulation_follows" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "regulations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "regulations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Textes communs (company_id vide) : lus par tous, écrits par le système seul. Un texte ajouté par une entreprise reste à elle.
CREATE POLICY regulations_read ON "regulations" FOR SELECT USING (company_id IS NULL OR current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY regulations_write ON "regulations" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "risks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "risks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "risks" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "site_handovers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "site_handovers" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "site_handovers" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "site_zones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "site_zones" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "site_zones" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "supplier_comparisons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "supplier_comparisons" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "supplier_comparisons" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "supplier_reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "supplier_reviews" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "supplier_reviews" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "surplus_moves" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "surplus_moves" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "surplus_moves" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "waste_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "waste_records" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "waste_records" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "dispute_items" TO btp_app;
    ALTER POLICY tenant_isolation ON "disputes" TO btp_app;
    ALTER POLICY tenant_isolation ON "installed_equipment" TO btp_app;
    ALTER POLICY tenant_isolation ON "material_surplus" TO btp_app;
    ALTER POLICY tenant_isolation ON "photo_comparisons" TO btp_app;
    ALTER POLICY tenant_isolation ON "regulation_follows" TO btp_app;
    ALTER POLICY regulations_read ON "regulations" TO btp_app;
    ALTER POLICY regulations_write ON "regulations" TO btp_app;
    ALTER POLICY tenant_isolation ON "risks" TO btp_app;
    ALTER POLICY tenant_isolation ON "site_handovers" TO btp_app;
    ALTER POLICY tenant_isolation ON "site_zones" TO btp_app;
    ALTER POLICY tenant_isolation ON "supplier_comparisons" TO btp_app;
    ALTER POLICY tenant_isolation ON "supplier_reviews" TO btp_app;
    ALTER POLICY tenant_isolation ON "surplus_moves" TO btp_app;
    ALTER POLICY tenant_isolation ON "waste_records" TO btp_app;
  END IF;
END $$;
