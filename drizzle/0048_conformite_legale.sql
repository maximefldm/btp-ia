ALTER TABLE "invoices" ADD COLUMN "legal" jsonb;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "legal" jsonb;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "seal" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Paiements reçus : inaltérables et chaînés (CGI, art. 286, I, 3° bis). Chaque empreinte contient la précédente de la même entreprise.
CREATE FUNCTION payment_seal(prev text, seq integer, id uuid, invoice_id uuid, amount integer, paid_on date, method text, reference text, created_at timestamptz) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(prev, seq, id, invoice_id, amount, paid_on - DATE '2000-01-01', method, reference, floor(extract(epoch FROM created_at) * 1000000)::bigint)::text, 'UTF8')), 'hex')
$$;--> statement-breakpoint
DO $$
DECLARE r record; last text := ''; n integer := 0; c uuid;
BEGIN
  PERFORM set_config('app.system', 'on', true);
  FOR r IN SELECT * FROM payments ORDER BY company_id, created_at, id LOOP
    IF c IS DISTINCT FROM r.company_id THEN c := r.company_id; last := ''; n := 0; END IF;
    n := n + 1;
    last := payment_seal(last, n, r.id, r.invoice_id, r.amount_cents, r.paid_on, r.method, r.reference, r.created_at);
    UPDATE payments SET seq = n, seal = last WHERE id = r.id;
  END LOOP;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_seq_uq" ON "payments" USING btree ("company_id","seq");--> statement-breakpoint
CREATE FUNCTION seal_payment() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE p record;
BEGIN
  -- Un paiement à la fois par entreprise, sinon deux empreintes auraient la même précédente.
  PERFORM pg_advisory_xact_lock(hashtextextended('payments:' || NEW.company_id, 0));
  SELECT seq, seal INTO p FROM payments WHERE company_id = NEW.company_id ORDER BY seq DESC LIMIT 1;
  NEW.seq := coalesce(p.seq, 0) + 1;
  NEW.seal := payment_seal(coalesce(p.seal, ''), NEW.seq, NEW.id, NEW.invoice_id, NEW.amount_cents, NEW.paid_on, NEW.method, NEW.reference, NEW.created_at);
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER payments_seal BEFORE INSERT ON "payments" FOR EACH ROW EXECUTE FUNCTION seal_payment();--> statement-breakpoint
CREATE FUNCTION protect_payment() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.erase', true) = 'on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Paiement enregistré : ni modifiable ni supprimable';
END $$;--> statement-breakpoint
CREATE TRIGGER payments_protect BEFORE UPDATE OR DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION protect_payment();--> statement-breakpoint
-- Les mentions légales d'une facture émise ne changent plus.
CREATE OR REPLACE FUNCTION protect_issued_invoice() RETURNS trigger AS $$
BEGIN
  IF OLD.status <> 'draft' THEN
    IF NEW.number IS DISTINCT FROM OLD.number OR NEW.total_ht_cents <> OLD.total_ht_cents OR NEW.total_vat_cents <> OLD.total_vat_cents
       OR NEW.total_ttc_cents <> OLD.total_ttc_cents OR NEW.client_id <> OLD.client_id OR NEW.issue_date IS DISTINCT FROM OLD.issue_date
       OR NEW.kind <> OLD.kind OR NEW.title <> OLD.title OR NEW.status = 'draft'
       OR NEW.retention_cents <> OLD.retention_cents OR NEW.reverse_charge <> OLD.reverse_charge OR NEW.progress IS DISTINCT FROM OLD.progress
       OR NEW.legal IS DISTINCT FROM OLD.legal THEN
      RAISE EXCEPTION 'Facture émise non modifiable : utiliser un avoir';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public;
