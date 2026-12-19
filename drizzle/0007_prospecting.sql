CREATE TABLE "prospect_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"segment" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"approved_by" uuid,
	"sent_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prospect_touches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"campaign_id" uuid,
	"channel" text NOT NULL,
	"direction" text DEFAULT 'out' NOT NULL,
	"status" text DEFAULT 'done' NOT NULL,
	"subject" text,
	"body" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prospects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text DEFAULT 'company' NOT NULL,
	"name" text NOT NULL,
	"contact_name" text,
	"email" text,
	"phone" text,
	"city" text,
	"segment" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"legal_basis" text DEFAULT 'legitimate_interest' NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"refusal_reason" text,
	"next_action_at" timestamp with time zone,
	"last_contact_at" timestamp with time zone,
	"client_id" uuid,
	"notes" text,
	"opted_out_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "prospect_touches" ADD CONSTRAINT "prospect_touches_prospect_id_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prospect_touches_prospect_idx" ON "prospect_touches" USING btree ("prospect_id","created_at");--> statement-breakpoint
CREATE INDEX "prospect_touches_campaign_idx" ON "prospect_touches" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "prospects_company_idx" ON "prospects" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "prospects_email_idx" ON "prospects" USING btree ("company_id","email");--> statement-breakpoint
ALTER TABLE "prospects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "prospects" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "prospects" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "prospect_campaigns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "prospect_campaigns" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "prospect_campaigns" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "prospect_touches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "prospect_touches" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "prospect_touches" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);
