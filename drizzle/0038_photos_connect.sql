CREATE TABLE "connect_photos" (
	"product_key" text PRIMARY KEY NOT NULL,
	"data" "bytea" NOT NULL,
	"credit" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Photos du catalogue : lues par toutes les entreprises, modifiées par l'administration seule.
ALTER TABLE "connect_photos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connect_photos" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY photos_read ON "connect_photos" FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY photos_write ON "connect_photos" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY photos_read ON "connect_photos" TO btp_app;
    ALTER POLICY photos_write ON "connect_photos" TO btp_app;
  END IF;
END $$;
