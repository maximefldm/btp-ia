-- Comptes, invitations, sessions et paiements : dans une transaction bornée à une entreprise, seules ses lignes existent.
-- Hors transaction bornée (connexion, invitation, choix de l'entreprise), l'application lit encore toutes les lignes :
-- elle cherche alors par jeton ou par personne, avant de connaître l'entreprise.
DO $$
DECLARE t text; col text; cond text;
BEGIN
  FOREACH t IN ARRAY ARRAY['memberships', 'invitations', 'sessions', 'billing_events', 'companies'] LOOP
    col := CASE WHEN t = 'companies' THEN 'id' ELSE 'company_id' END;
    cond := format($c$current_setting('app.system', true) = 'on' OR nullif(current_setting('app.company_id', true), '') IS NULL OR %I = nullif(current_setting('app.company_id', true), '')::uuid$c$, col);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_access ON public.%I', t);
    EXECUTE format('CREATE POLICY tenant_when_known ON public.%I USING (%s) WITH CHECK (%s)', t, cond, cond);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
      EXECUTE format('ALTER POLICY tenant_when_known ON public.%I TO btp_app', t);
    END IF;
  END LOOP;
END $$;
