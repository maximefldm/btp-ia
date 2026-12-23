CREATE TABLE "assistant_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"conversation_id" uuid,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assistant_devices" ADD CONSTRAINT "assistant_devices_conversation_id_ai_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."ai_conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_devices_token_uq" ON "assistant_devices" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "assistant_devices_user_idx" ON "assistant_devices" USING btree ("company_id","user_id");--> statement-breakpoint
-- Table métier : isolation par entreprise, comme les autres.
ALTER TABLE "assistant_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assistant_devices" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "assistant_devices" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "assistant_devices" TO btp_app;
  END IF;
END $$;
