-- Create audit trail table if not exists
CREATE TABLE IF NOT EXISTS public.audit_trail (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  old_values JSONB,
  new_values JSONB,
  changed_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.audit_trail ENABLE ROW LEVEL SECURITY;

-- Create policy for users to view their own audit records
CREATE POLICY "Users can view their own audit records" 
ON public.audit_trail 
FOR SELECT 
USING (changed_by = auth.uid());

DROP FUNCTION IF EXISTS public.get_audit_trail(uuid,text,text);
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
  created_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    a.id,
    a.table_name,
    a.record_id,
    a.action,
    a.old_values,
    a.new_values,
    a.changed_by,
    a.created_at
  FROM public.audit_trail a
  WHERE a.changed_by = auth.uid() AND p_user_id = auth.uid()
    AND (p_table_filter IS NULL OR a.table_name = p_table_filter)
    AND (p_record_filter IS NULL OR a.record_id = p_record_filter)
  ORDER BY a.created_at DESC
  LIMIT 100;
END;
$$;