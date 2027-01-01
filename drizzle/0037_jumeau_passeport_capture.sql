CREATE TABLE "building_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"building_id" uuid NOT NULL,
	"equipment_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"detail" text,
	"happened_on" date NOT NULL,
	"done_by" text,
	"next_on" date,
	"document_id" uuid,
	"shared" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "buildings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"client_id" uuid,
	"name" text NOT NULL,
	"kind" text DEFAULT 'house' NOT NULL,
	"address" text,
	"postal_code" text,
	"city" text,
	"built_year" integer,
	"surface_m2" double precision,
	"cadastral_ref" text,
	"notes" text,
	"token_hash" text,
	"expires_at" timestamp with time zone,
	"shared_with" text,
	"shared_at" timestamp with time zone,
	"shared_by" uuid,
	"opened_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "drawing_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"drawing_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"saved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_captures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"zone_id" uuid,
	"kind" text DEFAULT 'field' NOT NULL,
	"text" text,
	"document_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expected" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'saved' NOT NULL,
	"started_at" timestamp with time zone,
	"summary" text,
	"points" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unsure" text,
	"error" text,
	"consent" boolean DEFAULT false NOT NULL,
	"model" text,
	"report_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "zone_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"zone_id" uuid,
	"label" text NOT NULL,
	"brand" text,
	"reference" text,
	"quantity" double precision,
	"unit" text,
	"supplier_id" uuid,
	"placed_on" date,
	"document_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "zone_progress" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"progress" integer NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "installed_equipment" ALTER COLUMN "site_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "site_events" ADD COLUMN "zone_id" uuid;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "building_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "zone_id" uuid;--> statement-breakpoint
ALTER TABLE "connect_devices" ADD COLUMN "zone_id" uuid;--> statement-breakpoint
ALTER TABLE "connect_readings" ADD COLUMN "zone_id" uuid;--> statement-breakpoint
ALTER TABLE "installed_equipment" ADD COLUMN "building_id" uuid;--> statement-breakpoint
ALTER TABLE "installed_equipment" ADD COLUMN "zone_id" uuid;--> statement-breakpoint
ALTER TABLE "installed_equipment" ADD COLUMN "care_months" integer;--> statement-breakpoint
ALTER TABLE "installed_equipment" ADD COLUMN "last_care_on" date;--> statement-breakpoint
ALTER TABLE "site_zones" ADD COLUMN "drawing_id" uuid;--> statement-breakpoint
ALTER TABLE "site_zones" ADD COLUMN "room_id" text;--> statement-breakpoint
ALTER TABLE "building_events" ADD CONSTRAINT "building_events_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "building_events" ADD CONSTRAINT "building_events_equipment_id_installed_equipment_id_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."installed_equipment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drawing_versions" ADD CONSTRAINT "drawing_versions_drawing_id_site_drawings_id_fk" FOREIGN KEY ("drawing_id") REFERENCES "public"."site_drawings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_captures" ADD CONSTRAINT "site_captures_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_captures" ADD CONSTRAINT "site_captures_zone_id_site_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."site_zones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_materials" ADD CONSTRAINT "zone_materials_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_materials" ADD CONSTRAINT "zone_materials_zone_id_site_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."site_zones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_progress" ADD CONSTRAINT "zone_progress_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_progress" ADD CONSTRAINT "zone_progress_zone_id_site_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."site_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "building_events_building_idx" ON "building_events" USING btree ("building_id","happened_on");--> statement-breakpoint
CREATE INDEX "building_events_company_idx" ON "building_events" USING btree ("company_id","next_on");--> statement-breakpoint
CREATE INDEX "buildings_company_idx" ON "buildings" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "buildings_client_idx" ON "buildings" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "buildings_token_uq" ON "buildings" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "drawing_versions_drawing_idx" ON "drawing_versions" USING btree ("drawing_id","version");--> statement-breakpoint
CREATE INDEX "drawing_versions_company_idx" ON "drawing_versions" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "site_captures_site_idx" ON "site_captures" USING btree ("site_id","created_at");--> statement-breakpoint
CREATE INDEX "site_captures_company_idx" ON "site_captures" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "zone_materials_site_idx" ON "zone_materials" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "zone_materials_zone_idx" ON "zone_materials" USING btree ("zone_id");--> statement-breakpoint
CREATE INDEX "zone_materials_company_idx" ON "zone_materials" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "zone_progress_zone_idx" ON "zone_progress" USING btree ("zone_id","created_at");--> statement-breakpoint
CREATE INDEX "zone_progress_site_idx" ON "zone_progress" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "zone_progress_company_idx" ON "zone_progress" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "installed_equipment" ADD CONSTRAINT "installed_equipment_zone_id_site_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."site_zones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sites_building_idx" ON "sites" USING btree ("building_id");--> statement-breakpoint
CREATE INDEX "tasks_zone_idx" ON "tasks" USING btree ("zone_id");--> statement-breakpoint
CREATE INDEX "installed_equipment_building_idx" ON "installed_equipment" USING btree ("building_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_zones_room_uq" ON "site_zones" USING btree ("drawing_id","room_id") WHERE "site_zones"."deleted_at" is null;--> statement-breakpoint
-- Un équipement posé appartient à un chantier ; un équipement déjà là, à un bâtiment.
ALTER TABLE "installed_equipment" ADD CONSTRAINT "installed_equipment_owner_ck" CHECK (site_id IS NOT NULL OR building_id IS NOT NULL);--> statement-breakpoint
ALTER TABLE "building_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "building_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "building_events" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "buildings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "buildings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "buildings" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "drawing_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "drawing_versions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "drawing_versions" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "site_captures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "site_captures" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "site_captures" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "zone_materials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "zone_materials" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "zone_materials" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "zone_progress" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "zone_progress" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "zone_progress" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "building_events" TO btp_app;
    ALTER POLICY tenant_isolation ON "buildings" TO btp_app;
    ALTER POLICY tenant_isolation ON "drawing_versions" TO btp_app;
    ALTER POLICY tenant_isolation ON "site_captures" TO btp_app;
    ALTER POLICY tenant_isolation ON "zone_materials" TO btp_app;
    ALTER POLICY tenant_isolation ON "zone_progress" TO btp_app;
  END IF;
END $$;
