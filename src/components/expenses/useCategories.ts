import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useDemoMode } from '@/contexts/demo';
import { useAuth } from '@/contexts/auth';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/errors';
import { trackFailure, trackRecord } from '@/lib/analytics';
export interface ExpenseCategory { id: string; name: string; description?: string; icon?: string | null; color?: string | null }
const DEMO: ExpenseCategory[] = [{ id: 'demo-1', name: 'Офисные расходы', description: '', icon: '🏢', color: '#3B82F6' }];
export function useCategories() {
 const { user } = useAuth(); const { isDemo } = useDemoMode(); const client = useQueryClient();
 const key = ['categories', isDemo ? 'demo' : user?.id];
 const query = useQuery({ queryKey: key, enabled: isDemo || Boolean(user), queryFn: async ({signal}) => {
  if (isDemo) return DEMO;
  const { data, error } = await supabase.from('expense_categories').select('*').eq('user_id',user!.id).order('name').abortSignal(signal);
  if (error) throw error; return data;
 }});
 const guard = () => { if (isDemo) { toast.info('В демо-режиме изменения не сохраняются'); return false; } if (!user) { toast.error('Войдите в аккаунт'); return false; } return true; };
 const createCategory = async (payload: Omit<ExpenseCategory,'id'>) => {
  if (!guard() || !payload.name.trim()) return null;
  const {data,error} = await supabase.from('expense_categories').insert({...payload,name:payload.name.trim(),user_id:user!.id}).select('*').single();
  if (error) { trackFailure(error, 'categories'); toast.error(errorMessage(error)); return null; } trackRecord('categories', 'created'); await client.invalidateQueries({queryKey:key}); return data;
 };
 const updateCategory = async (payload: ExpenseCategory) => {
  if (!guard()) return null;
  const {data,error} = await supabase.from('expense_categories').update({name:payload.name.trim(),description:payload.description ?? '',icon:payload.icon,color:payload.color,updated_at:new Date().toISOString()}).eq('id',payload.id).eq('user_id',user!.id).select('*').single();
  if (error) { trackFailure(error, 'categories'); toast.error(errorMessage(error)); return null; } trackRecord('categories', 'updated'); await client.invalidateQueries({queryKey:key}); return data;
 };
 const deleteCategory = async (id: string) => {
  if (!guard()) return false;
  const {error} = await supabase.from('expense_categories').delete().eq('id',id).eq('user_id',user!.id).select('id').single();
  if (error) { trackFailure(error, 'categories'); toast.error(errorMessage(error)); return false; } trackRecord('categories', 'deleted'); await client.invalidateQueries({queryKey:key}); return true;
 };
 return {categories:query.data ?? [],loading:query.isLoading,error:query.error,fetchCategories:query.refetch,createCategory,updateCategory,deleteCategory};
}
