import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/errors';
import { trackFailure, trackRecord } from '@/lib/analytics';
export interface ChartOfAccount { id: string; account_code: string; account_name: string; account_type: 'Assets'|'Liabilities'|'Equity'|'Revenue'|'Expenses'; parent_account_id?: string; is_active: boolean; created_at: string; updated_at: string }
export function useChartOfAccounts() {
 const {user}=useAuth(); const {isDemo}=useDemoMode(); const client=useQueryClient(); const key=['accounts',isDemo?'demo':user?.id];
 const query=useQuery({queryKey:key,enabled:isDemo||Boolean(user),queryFn:async ({signal})=>{
  if(isDemo) return [] as ChartOfAccount[];
  const {data,error}=await supabase.from('chart_of_accounts').select('*').eq('user_id',user!.id).order('account_code').abortSignal(signal);
  if(error) throw error; return data as ChartOfAccount[];
 }});
 const guard=()=>{if(isDemo){toast.info('В демо-режиме изменения не сохраняются');return false;}return Boolean(user);};
 const createAccount=async (payload:Omit<ChartOfAccount,'id'|'created_at'|'updated_at'>)=>{
  if(!guard())return false;
  const {error}=await supabase.from('chart_of_accounts').insert({...payload,user_id:user!.id,parent_account_id:payload.parent_account_id||null});
  if(error){trackFailure(error,'chart_of_accounts');toast.error(errorMessage(error));return false;}trackRecord('chart_of_accounts','created');await client.invalidateQueries({queryKey:key});toast.success('Счёт создан');return true;
 };
 const updateAccount=async (id:string,updates:Partial<ChartOfAccount>)=>{
  if(!guard())return false;
  const {error}=await supabase.from('chart_of_accounts').update({...updates,...('parent_account_id' in updates?{parent_account_id:updates.parent_account_id||null}:{}),updated_at:new Date().toISOString()}).eq('id',id).eq('user_id',user!.id).select('id').single();
  if(error){trackFailure(error,'chart_of_accounts');toast.error(errorMessage(error));return false;}trackRecord('chart_of_accounts','updated');await client.invalidateQueries({queryKey:key});toast.success('Счёт обновлён');return true;
 };
 const deleteAccount=async (id:string)=>{
  if(!guard())return false;
  const {error}=await supabase.from('chart_of_accounts').delete().eq('id',id).eq('user_id',user!.id).select('id').single();
  if(error){trackFailure(error,'chart_of_accounts');toast.error(errorMessage(error));return false;}trackRecord('chart_of_accounts','deleted');await client.invalidateQueries({queryKey:key});toast.success('Счёт удалён');return true;
 };
 return {accounts:query.data??[],loading:query.isLoading,error:query.error,createAccount,updateAccount,deleteAccount,fetchAccounts:query.refetch};
}
