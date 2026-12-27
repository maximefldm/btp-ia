CREATE TABLE "quote_signatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"quote_version" integer NOT NULL,
	"consumer" boolean NOT NULL,
	"presented_pdf" "bytea" NOT NULL,
	"presented_sha256" text NOT NULL,
	"box" jsonb NOT NULL,
	"channel" text,
	"contact" text,
	"code_hash" text,
	"code_expires_at" timestamp with time zone,
	"code_tries" integer DEFAULT 0 NOT NULL,
	"signer_name" text,
	"drawing" "bytea",
	"early_start" boolean DEFAULT false NOT NULL,
	"signed_at" timestamp with time zone,
	"signed_pdf" "bytea",
	"signed_sha256" text,
	"withdrawal_until" date,
	"withdrawn_at" timestamp with time zone,
	"withdrawal" jsonb,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seal_keys" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"certificate" text NOT NULL,
	"private_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "quote_signatures" ADD CONSTRAINT "quote_signatures_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quote_signatures_quote_idx" ON "quote_signatures" USING btree ("quote_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quote_signatures_open_uq" ON "quote_signatures" USING btree ("quote_id") WHERE status = 'open';--> statement-breakpoint
ALTER TABLE "quote_signatures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "quote_signatures" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "quote_signatures" USING (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid) WITH CHECK (current_setting('app.system', true) = 'on' OR company_id = nullif(current_setting('app.company_id', true), '')::uuid);--> statement-breakpoint
-- Clé du cachet : jamais visible depuis une entreprise, le système seul la lit.
ALTER TABLE "seal_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "seal_keys" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY system_only ON "seal_keys" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY tenant_isolation ON "quote_signatures" TO btp_app;
    ALTER POLICY system_only ON "seal_keys" TO btp_app;
  END IF;
END $$;
