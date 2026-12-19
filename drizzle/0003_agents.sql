CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"agent" text NOT NULL,
	"trigger" text NOT NULL,
	"trigger_key" text,
	"entity_type" text,
	"entity_id" uuid,
	"chain_id" uuid,
	"acting_user_id" uuid NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"instructions" text NOT NULL,
	"output" text,
	"actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "agent_runs_company_idx" ON "agent_runs" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_runs_trigger_idx" ON "agent_runs" USING btree ("company_id","trigger_key");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_runs_running_entity_uq" ON "agent_runs" ("company_id", "entity_id") WHERE "status" = 'running' AND "entity_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_runs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "agent_runs" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);
