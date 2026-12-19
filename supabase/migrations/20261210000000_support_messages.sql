-- Messages between users and the administrators of Suzu («Поддержка»). Every user has one conversation with
-- the administrators; an administrator sees all of them and may also write first. Rows are only ever added
-- through the functions below, so a user cannot write on behalf of an administrator or into another
-- conversation. There is no realtime server, so the app polls.
--
-- Administrators are listed in public.app_admins, which only the database owner can change:
--   INSERT INTO public.app_admins(user_id) SELECT id FROM auth.users WHERE email = '…';
CREATE TABLE public.app_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_admins FROM anon, authenticated;

CREATE FUNCTION public.is_app_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.app_admins WHERE user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.is_app_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_app_admin() TO authenticated;

CREATE TABLE public.support_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- The conversation: the user the administrators talk to.
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_admin boolean NOT NULL,
  author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  body text NOT NULL CONSTRAINT support_messages_body_check CHECK (length(btrim(body)) > 0 AND length(body) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- When the other side opened it.
  read_at timestamptz
);
CREATE INDEX support_messages_conversation ON public.support_messages(user_id, id);
CREATE INDEX support_messages_unread_by_admins ON public.support_messages(user_id) WHERE read_at IS NULL AND NOT from_admin;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own conversation or administrator" ON public.support_messages FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());
REVOKE ALL ON public.support_messages FROM anon, authenticated;
GRANT SELECT ON public.support_messages TO authenticated;

-- p_user_id NULL: the caller writes to the administrators. Otherwise an administrator writes to that user.
CREATE FUNCTION public.send_support_message(p_body text, p_user_id uuid DEFAULT NULL)
RETURNS public.support_messages LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_row public.support_messages;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Войдите в аккаунт' USING ERRCODE = '42501'; END IF;
  IF v_body = '' THEN RAISE EXCEPTION 'Сообщение пустое' USING ERRCODE = '23514'; END IF;
  IF length(v_body) > 4000 THEN RAISE EXCEPTION 'Сообщение длиннее 4000 символов' USING ERRCODE = '23514'; END IF;
  IF p_user_id IS NULL OR p_user_id = v_caller THEN
    -- Against floods: a user conversation takes at most 50 messages a day.
    IF (SELECT count(*) FROM public.support_messages
        WHERE user_id = v_caller AND NOT from_admin AND created_at > now() - interval '1 day') >= 50 THEN
      RAISE EXCEPTION 'Слишком много сообщений за сутки. Попробуйте позже.' USING ERRCODE = '54000';
    END IF;
    INSERT INTO public.support_messages(user_id, from_admin, author_id, body)
      VALUES (v_caller, false, v_caller, v_body) RETURNING * INTO v_row;
  ELSE
    IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Недостаточно прав' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
      RAISE EXCEPTION 'Пользователь не найден' USING ERRCODE = '23503';
    END IF;
    INSERT INTO public.support_messages(user_id, from_admin, author_id, body)
      VALUES (p_user_id, true, v_caller, v_body) RETURNING * INTO v_row;
  END IF;
  RETURN v_row;
END $$;

-- Marks the other side's messages as read: the caller's own conversation, or for an administrator a user's.
CREATE FUNCTION public.mark_support_read(p_user_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_caller uuid := auth.uid(); v_count integer;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Войдите в аккаунт' USING ERRCODE = '42501'; END IF;
  IF p_user_id IS NULL OR p_user_id = v_caller THEN
    UPDATE public.support_messages SET read_at = now() WHERE user_id = v_caller AND from_admin AND read_at IS NULL;
  ELSE
    IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Недостаточно прав' USING ERRCODE = '42501'; END IF;
    UPDATE public.support_messages SET read_at = now() WHERE user_id = p_user_id AND NOT from_admin AND read_at IS NULL;
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

-- Unread messages for the badge: replies of the administrators in the caller's conversation and, for an
-- administrator, the users' messages in other conversations.
CREATE FUNCTION public.support_unread_count()
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_caller uuid := auth.uid(); v_count integer;
BEGIN
  IF v_caller IS NULL THEN RETURN 0; END IF;
  SELECT count(*) INTO v_count FROM public.support_messages WHERE user_id = v_caller AND from_admin AND read_at IS NULL;
  IF public.is_app_admin() THEN
    v_count := v_count + (SELECT count(*) FROM public.support_messages
      WHERE user_id <> v_caller AND NOT from_admin AND read_at IS NULL);
  END IF;
  RETURN v_count;
END $$;

-- Conversations for administrators, the latest first. plpgsql, because auth.users is only resolved at run time.
CREATE FUNCTION public.admin_support_conversations()
RETURNS TABLE(user_id uuid, email text, full_name text, organization_name text, last_body text, last_from_admin boolean, last_at timestamptz, unread integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Недостаточно прав' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT c.user_id, u.email::text, p.full_name, p.organization_name, l.body, l.from_admin, l.created_at, c.unread
  FROM (SELECT m.user_id, max(m.id) AS last_id,
               (count(*) FILTER (WHERE NOT m.from_admin AND m.read_at IS NULL))::integer AS unread
        FROM public.support_messages m GROUP BY m.user_id) c
  JOIN public.support_messages l ON l.id = c.last_id
  LEFT JOIN auth.users u ON u.id = c.user_id
  LEFT JOIN public.profiles p ON p.id = c.user_id
  ORDER BY l.id DESC
  LIMIT 500;
END $$;

-- Finds a user by e-mail, name or organization, so an administrator can write first.
CREATE FUNCTION public.admin_find_users(p_query text)
RETURNS TABLE(user_id uuid, email text, full_name text, organization_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_pattern text;
BEGIN
  IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Недостаточно прав' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_query, ''))) < 2 THEN RETURN; END IF;
  v_pattern := '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  RETURN QUERY
  SELECT u.id, u.email::text, p.full_name, p.organization_name
  FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id
  WHERE u.email ILIKE v_pattern OR p.full_name ILIKE v_pattern OR p.organization_name ILIKE v_pattern
  ORDER BY u.email
  LIMIT 20;
END $$;

REVOKE ALL ON FUNCTION public.send_support_message(text, uuid), public.mark_support_read(uuid), public.support_unread_count(),
  public.admin_support_conversations(), public.admin_find_users(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_support_message(text, uuid), public.mark_support_read(uuid), public.support_unread_count(),
  public.admin_support_conversations(), public.admin_find_users(text) TO authenticated;
