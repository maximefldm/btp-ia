CREATE TABLE "sync_mutations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"client_mutation_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"result" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sync_mutations_uq" ON "sync_mutations" USING btree ("company_id","client_mutation_id");--> statement-breakpoint
ALTER TABLE "sync_mutations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sync_mutations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "sync_mutations" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);
