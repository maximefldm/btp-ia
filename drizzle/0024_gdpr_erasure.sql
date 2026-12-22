-- RGPD : purge du journal ancien et effacement complet d'une entreprise fermée.
-- Les protections restent actives partout ailleurs : elles ne cèdent que dans une transaction qui pose app.erase = 'on' (services/privacy.ts).
CREATE OR REPLACE FUNCTION protect_issued_invoice_delete() RETURNS trigger AS $$
BEGIN
  IF OLD.status <> 'draft' AND current_setting('app.erase', true) IS DISTINCT FROM 'on' THEN RAISE EXCEPTION 'Facture émise non supprimable'; END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public;--> statement-breakpoint
CREATE OR REPLACE FUNCTION protect_issued_invoice_lines() RETURNS trigger AS $$
DECLARE st text;
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.erase', true) = 'on' THEN RETURN OLD; END IF;
  SELECT status INTO st FROM invoices WHERE id = COALESCE(NEW.invoice_id, OLD.invoice_id);
  IF st IS NOT NULL AND st <> 'draft' THEN RAISE EXCEPTION 'Lignes d''une facture émise non modifiables'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public;--> statement-breakpoint
CREATE OR REPLACE FUNCTION audit_append_only() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.erase', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    -- Seules l'adresse IP et les données jointes peuvent être retirées : qui a fait quoi et quand ne change pas.
    IF NEW.id = OLD.id AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id AND NEW.actor = OLD.actor
       AND NEW.action = OLD.action AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id AND NEW.created_at = OLD.created_at THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'Journal d''audit en ajout seul';
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public;
