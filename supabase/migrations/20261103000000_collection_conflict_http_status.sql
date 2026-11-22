-- A stale application revision is a permanent conflict, not a serialization
-- failure. PT409 returns HTTP 409 without PostgREST retrying the transaction.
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
  IF v_revision IS NULL THEN RAISE EXCEPTION 'Данные изменились в другой вкладке. Обновите страницу и повторите изменение.' USING ERRCODE = 'PT409'; END IF;
  RETURN v_revision;
END $$;
REVOKE ALL ON FUNCTION public.save_user_collection(uuid,text,jsonb,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_user_collection(uuid,text,jsonb,integer) TO authenticated;
