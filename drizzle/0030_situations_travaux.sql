ALTER TABLE "invoices" ADD COLUMN "reverse_charge" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "progress" jsonb;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "retention_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "retention_due_date" date;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "reverse_charge" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Facture émise : la retenue, l'avancement et l'autoliquidation sont figés aussi (seule la date de libération peut changer).
CREATE OR REPLACE FUNCTION protect_issued_invoice() RETURNS trigger AS $$
BEGIN
  IF OLD.status <> 'draft' THEN
    IF NEW.number IS DISTINCT FROM OLD.number OR NEW.total_ht_cents <> OLD.total_ht_cents OR NEW.total_vat_cents <> OLD.total_vat_cents
       OR NEW.total_ttc_cents <> OLD.total_ttc_cents OR NEW.client_id <> OLD.client_id OR NEW.issue_date IS DISTINCT FROM OLD.issue_date
       OR NEW.kind <> OLD.kind OR NEW.title <> OLD.title OR NEW.status = 'draft'
       OR NEW.retention_cents <> OLD.retention_cents OR NEW.reverse_charge <> OLD.reverse_charge OR NEW.progress IS DISTINCT FROM OLD.progress THEN
      RAISE EXCEPTION 'Facture émise non modifiable : utiliser un avoir';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public;
