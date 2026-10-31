import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {useAuth} from '@/contexts/auth';
import {useDemoMode} from '@/contexts/demo';
import type {Json} from '@/integrations/supabase/types';
export interface AuditTrailRecord {id:string;table_name:string;record_id:string;action:string;old_values:Json;new_values:Json;changed_by:string;created_at:string}
export function useAuditTrail(){
 const {user}=useAuth();const {isDemo}=useDemoMode();const [filters,setFilters]=useState<{table?:string;record?:string}>({});
 const query=useQuery({queryKey:['audit',isDemo?'demo':user?.id,filters],enabled:isDemo||Boolean(user),queryFn:async()=>{
  if(isDemo)return [] as AuditTrailRecord[];
  const {data,error}=await supabase.rpc('get_audit_trail',{p_user_id:user!.id,p_table_filter:filters.table||undefined,p_record_filter:filters.record||undefined});
  if(error)throw error;return data;
 }});
 return {auditRecords:query.data??[],loading:query.isLoading,error:query.error,fetchAuditTrail:(table?:string,record?:string)=>{setFilters({table,record});void query.refetch();}};
}
