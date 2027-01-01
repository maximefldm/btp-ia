CREATE TABLE "call_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"call_id" uuid,
	"inbox_message_id" uuid,
	"status" text DEFAULT 'asked' NOT NULL,
	"asked_by" uuid,
	"refused_by" uuid,
	"agreed_at" timestamp with time zone,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"started_at" timestamp with time zone,
	"tries" integer DEFAULT 0 NOT NULL,
	"summary" text,
	"points" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unsure" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "call_notes" ADD CONSTRAINT "call_notes_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_notes" ADD CONSTRAINT "call_notes_inbox_message_id_inbox_messages_id_fk" FOREIGN KEY ("inbox_message_id") REFERENCES "public"."inbox_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "call_notes_call_uq" ON "call_notes" USING btree ("call_id");--> statement-breakpoint
CREATE UNIQUE INDEX "call_notes_inbox_uq" ON "call_notes" USING btree ("inbox_message_id");--> statement-breakpoint
CREATE INDEX "call_notes_company_idx" ON "call_notes" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "call_notes_open_idx" ON "call_notes" USING btree ("created_at") WHERE status in ('asked', 'refused', 'on', 'stopped', 'briefing');--> statement-breakpoint
-- Table métier : isolation par entreprise, comme les autres.
ALTER TABLE "call_notes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "call_notes" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "call_notes" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "call_notes" TO btp_app;
  END IF;
END $$;
