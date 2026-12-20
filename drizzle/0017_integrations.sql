CREATE TABLE "company_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"status" text DEFAULT 'connected' NOT NULL,
	"label" text,
	"external_id" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secrets" text,
	"sync_cursor" text,
	"last_sync_at" timestamp with time zone,
	"last_error" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "einvoice_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"connection_id" uuid,
	"external_id" text,
	"status" text DEFAULT 'submitted' NOT NULL,
	"last_error" text,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"submitted_by" uuid,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inbox_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"connection_id" uuid,
	"channel" text NOT NULL,
	"direction" text DEFAULT 'in' NOT NULL,
	"external_id" text,
	"thread_key" text,
	"from_addr" text,
	"from_name" text,
	"to_addr" text,
	"subject" text,
	"body" text DEFAULT '' NOT NULL,
	"client_id" uuid,
	"status" text DEFAULT 'new' NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ai_analysis" jsonb,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "einvoice_submissions" ADD CONSTRAINT "einvoice_submissions_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einvoice_submissions" ADD CONSTRAINT "einvoice_submissions_connection_id_company_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."company_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_connection_id_company_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."company_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_connections_provider_uq" ON "company_connections" USING btree ("company_id","provider");--> statement-breakpoint
CREATE INDEX "company_connections_ext_idx" ON "company_connections" USING btree ("provider","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "einvoice_submissions_invoice_uq" ON "einvoice_submissions" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "einvoice_submissions_status_idx" ON "einvoice_submissions" USING btree ("company_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "inbox_messages_ext_uq" ON "inbox_messages" USING btree ("company_id","channel","external_id");--> statement-breakpoint
CREATE INDEX "inbox_messages_list_idx" ON "inbox_messages" USING btree ("company_id","status","received_at");--> statement-breakpoint
CREATE INDEX "inbox_messages_thread_idx" ON "inbox_messages" USING btree ("company_id","thread_key");--> statement-breakpoint
ALTER TABLE "company_connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "company_connections" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "company_connections" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "inbox_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "inbox_messages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "inbox_messages" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "einvoice_submissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "einvoice_submissions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "einvoice_submissions" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);
