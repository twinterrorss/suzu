
-- Create function to get audit trail
CREATE OR REPLACE FUNCTION public.get_audit_trail(
  p_user_id UUID,
  p_table_filter TEXT DEFAULT NULL,
  p_record_filter TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  table_name TEXT,
  record_id TEXT,
  action TEXT,
  old_values JSONB,
  new_values JSONB,
  changed_by UUID,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    at.id,
    at.table_name,
    at.record_id::TEXT,
    at.action,
    at.old_values,
    at.new_values,
    at.changed_by,
    at.created_at
  FROM public.audit_trail at
  WHERE at.changed_by = auth.uid() AND p_user_id = auth.uid()
    AND (p_table_filter IS NULL OR at.table_name = p_table_filter)
    AND (p_record_filter IS NULL OR at.record_id::TEXT = p_record_filter)
  ORDER BY at.created_at DESC
  LIMIT 100;
END;
$$;

-- Create function to get chart of accounts
CREATE OR REPLACE FUNCTION public.get_chart_of_accounts(
  p_user_id UUID
)
RETURNS TABLE (
  id UUID,
  account_code TEXT,
  account_name TEXT,
  account_type TEXT,
  parent_account_id UUID,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    coa.id,
    coa.account_code,
    coa.account_name,
    coa.account_type,
    coa.parent_account_id,
    coa.is_active,
    coa.created_at,
    coa.updated_at
  FROM public.chart_of_accounts coa
  WHERE coa.user_id = auth.uid() AND p_user_id = auth.uid()
  ORDER BY coa.account_code;
END;
$$;
