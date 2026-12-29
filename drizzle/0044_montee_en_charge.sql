-- N'attend pas derrière une requête en cours : échoue proprement, à relancer.
SET LOCAL lock_timeout = '10s';--> statement-breakpoint
CREATE TABLE "live_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "live_events_created_idx" ON "live_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "live_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "live_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Une entreprise dépose un événement à son nom, seul le système les lit et les efface.
CREATE POLICY system_only ON "live_events" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on' OR payload ->> 'c' = nullif(current_setting('app.company_id', true), ''));--> statement-breakpoint
-- Sur Supabase, la règle ne vaut que pour le rôle de l'application (jamais anon ni authenticated).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'btp_app') THEN
    ALTER POLICY system_only ON "live_events" TO btp_app;
    GRANT SELECT, INSERT, DELETE ON "live_events" TO btp_app;
  END IF;
END $$;--> statement-breakpoint
-- Lecture par entreprise via l'index, au lieu de parcourir les lignes de toutes les entreprises.
-- « système OU entreprise = X » empêche PostgreSQL d'utiliser l'index sur company_id : le temps de chaque page grandissait
-- avec le nombre d'entreprises clientes. Même règle écrite en intervalle : [X, X] pour une entreprise, tout pour le système,
-- rien si aucune entreprise n'est posée (comparaison avec NULL). WITH CHECK (écritures) ne change pas.
DO $$
DECLARE r record; c text := $c$nullif(current_setting('app.company_id', true), '')::uuid$c$; s text := $c$current_setting('app.system', true) = 'on'$c$;
BEGIN
  FOR r IN 
    -- company_id facultatif : une ligne sans entreprise doit rester visible du système, l'ancienne règle est gardée.
    SELECT p.tablename FROM pg_policies p JOIN pg_attribute a ON a.attrelid = format('public.%I', p.tablename)::regclass AND a.attname = 'company_id'
    WHERE p.schemaname = 'public' AND p.policyname = 'tenant_isolation' AND a.attnotnull
  LOOP
    EXECUTE format($q$ALTER POLICY tenant_isolation ON public.%I USING (
      company_id >= CASE WHEN %s THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE %s END
      AND company_id <= CASE WHEN %s THEN 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid ELSE %s END)$q$, r.tablename, s, c, s, c);
  END LOOP;
  -- Index manquants : toute table lue par entreprise en a un qui commence par company_id.
  FOR r IN
    SELECT c.relname AS tablename FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'company_id'
    WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
      AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indkey[0] = a.attnum AND i.indpred IS NULL)
  LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (company_id)', r.tablename || '_tenant_idx', r.tablename);
  END LOOP;
END $$;
