import { useEffect, useRef, type SetStateAction } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { collectionKey } from '@/lib/queryKeys';
import { errorMessage } from '@/lib/errors';
import { trackFailure, trackRecordChanges } from '@/lib/analytics';
import type { Json } from '@/integrations/supabase/types';

type StoredCollection<T> = { records: T[]; revision: number };

/** A user's collection is committed atomically; stale writes are rejected by PostgreSQL. */
export function useCollection<T>(name: string, demoRecords: T[] = []) {
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  const queryClient = useQueryClient();
  const key = collectionKey(name, user?.id, isDemo);
  const owner = user?.id;
  const pending = useRef(false);
  const query = useQuery({
    queryKey: key,
    enabled: isDemo || Boolean(owner),
    queryFn: async ({ signal }): Promise<StoredCollection<T>> => {
      if (isDemo) return { records: demoRecords, revision: 0 };
      const { data, error } = await supabase.from('user_collections').select('records, revision')
        .eq('user_id', owner!).eq('name', name).abortSignal(signal).maybeSingle();
      if (error) throw error;
      if (data && !Array.isArray(data.records)) throw new Error('Некорректный формат сохранённых данных');
      return { records: (data?.records ?? []) as unknown as T[], revision: data?.revision ?? 0 };
    },
  });
  useEffect(() => {
    if (query.error) toast.error(`Не удалось загрузить данные: ${errorMessage(query.error)}`);
  }, [query.error]);

  const save = async (update: SetStateAction<T[]>): Promise<boolean> => {
    if (isDemo) { toast.info('В демо-режиме изменения не сохраняются'); return false; }
    if (!owner) { toast.error('Войдите в аккаунт'); return false; }
    if (pending.current) { toast.info('Дождитесь завершения сохранения'); return false; }
    const current = queryClient.getQueryData<StoredCollection<T>>(key);
    if (!current || query.isError || query.isFetching) { toast.error('Дождитесь успешной загрузки данных'); return false; }
    pending.current = true;
    try {
      const records = typeof update === 'function' ? update(current.records) : update;
      const { data, error } = await supabase.rpc('save_user_collection', {
        p_user_id: owner,
        p_name: name,
        p_records: JSON.parse(JSON.stringify(records)) as Json,
        p_revision: current.revision,
      });
      if (error) throw error;
      const { data: session } = await supabase.auth.getSession();
      if (session.session?.user.id === owner) queryClient.setQueryData(key, { records, revision: data });
      trackRecordChanges(name, current.records, records);
      return true;
    } catch (error) {
      trackFailure(error, name);
      toast.error(`Изменения не сохранены: ${errorMessage(error)}`);
      void queryClient.invalidateQueries({ queryKey: key });
      return false;
    } finally { pending.current = false; }
  };
  return [query.data?.records ?? (isDemo ? demoRecords : []), save, query] as const;
}
