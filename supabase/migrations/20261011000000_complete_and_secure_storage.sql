CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, full_name text, organization_name text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.chart_of_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_code text NOT NULL, account_name text NOT NULL, account_type text NOT NULL,
  parent_account_id uuid REFERENCES public.chart_of_accounts(id), is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id, account_code)
);
CREATE TABLE IF NOT EXISTS public.expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) > 0), description text NOT NULL DEFAULT '', icon text, color text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id, name)
);
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS other_type text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS public.user_collections (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name IN ('sales','transactions','expenses','employees','inventory','payroll','tax_calculations','powers_of_attorney')),
  records jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(records) = 'array'),
  revision integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,name)
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_collections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Own profile" ON public.profiles;
CREATE POLICY "Own profile" ON public.profiles FOR ALL TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS "Own accounts" ON public.chart_of_accounts;
CREATE POLICY "Own accounts" ON public.chart_of_accounts FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Own categories" ON public.expense_categories;
CREATE POLICY "Own categories" ON public.expense_categories FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Read own collections" ON public.user_collections;
CREATE POLICY "Read own collections" ON public.user_collections FOR SELECT TO authenticated USING (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.chart_of_accounts, public.expense_categories, public.clients, public.invoices TO authenticated;
REVOKE ALL ON public.user_collections FROM anon, authenticated;
GRANT SELECT ON public.user_collections TO authenticated;

CREATE OR REPLACE FUNCTION public.save_user_collection(p_user_id uuid, p_name text, p_records jsonb, p_revision integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_revision integer;
BEGIN
  IF v_user IS NULL OR p_user_id IS DISTINCT FROM v_user THEN RAISE EXCEPTION 'Authentication required or account changed' USING ERRCODE = '42501'; END IF;
  IF p_records IS NULL OR jsonb_typeof(p_records) <> 'array' OR p_revision IS NULL OR p_revision < 0 THEN
    RAISE EXCEPTION 'Invalid collection';
  END IF;
  IF p_revision = 0 THEN
    INSERT INTO public.user_collections(user_id,name,records,revision) VALUES(v_user,p_name,p_records,1)
      ON CONFLICT DO NOTHING RETURNING revision INTO v_revision;
  ELSE
    UPDATE public.user_collections SET records = p_records, revision = revision + 1, updated_at = now()
      WHERE user_id = v_user AND name = p_name AND revision = p_revision RETURNING revision INTO v_revision;
  END IF;
  IF v_revision IS NULL THEN RAISE EXCEPTION 'Данные изменились в другой вкладке. Обновите страницу и повторите изменение.' USING ERRCODE = '40001'; END IF;
  RETURN v_revision;
END $$;
REVOKE ALL ON FUNCTION public.save_user_collection(uuid,text,jsonb,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_user_collection(uuid,text,jsonb,integer) TO authenticated;

DROP FUNCTION IF EXISTS public.get_audit_trail(uuid,text,text);
CREATE FUNCTION public.get_audit_trail(p_user_id uuid, p_table_filter text DEFAULT NULL, p_record_filter text DEFAULT NULL)
RETURNS TABLE(id uuid, table_name text, record_id text, action text, old_values jsonb, new_values jsonb, changed_by uuid, created_at timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT a.id,a.table_name,a.record_id::text,a.action,a.old_values,a.new_values,a.changed_by,a.created_at
  FROM public.audit_trail a WHERE a.changed_by = auth.uid() AND p_user_id = auth.uid()
    AND (p_table_filter IS NULL OR a.table_name = p_table_filter) AND (p_record_filter IS NULL OR a.record_id::text = p_record_filter)
  ORDER BY a.created_at DESC LIMIT 100;
$$;
CREATE OR REPLACE FUNCTION public.get_chart_of_accounts(p_user_id uuid)
RETURNS TABLE(id uuid,account_code text,account_name text,account_type text,parent_account_id uuid,is_active boolean,created_at timestamptz,updated_at timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
 SELECT a.id,a.account_code,a.account_name,a.account_type,a.parent_account_id,a.is_active,a.created_at,a.updated_at
 FROM public.chart_of_accounts a WHERE a.user_id = auth.uid() AND p_user_id = auth.uid() ORDER BY a.account_code;
$$;
REVOKE ALL ON FUNCTION public.get_audit_trail(uuid,text,text), public.get_chart_of_accounts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_audit_trail(uuid,text,text), public.get_chart_of_accounts(uuid) TO authenticated;
GRANT SELECT ON public.audit_trail TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.audit_trail FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_row jsonb; new_row jsonb;
BEGIN
 IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD); END IF;
 IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW); END IF;
 INSERT INTO public.audit_trail(table_name,record_id,action,old_values,new_values,changed_by)
 VALUES(TG_TABLE_NAME,coalesce(new_row->>'id',old_row->>'id',new_row->>'name',old_row->>'name'),TG_OP,old_row,new_row,auth.uid());
 IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.record_audit() FROM PUBLIC, anon, authenticated;
DO $$ DECLARE table_name text;
BEGIN
 FOREACH table_name IN ARRAY ARRAY['clients','invoices','profiles','expense_categories','chart_of_accounts','user_collections'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS audit_changes ON public.%I',table_name);
  EXECUTE format('CREATE TRIGGER audit_changes AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.record_audit()',table_name);
 END LOOP;
END $$;

INSERT INTO public.profiles(id,full_name,organization_name)
 SELECT id,raw_user_meta_data->>'full_name',raw_user_meta_data->>'organization_name' FROM auth.users ON CONFLICT(id) DO NOTHING;
