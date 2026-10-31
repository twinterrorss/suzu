
-- Create invoices table (similar to "Продажи")
CREATE TABLE public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  "number" TEXT NOT NULL,
  client TEXT NOT NULL,
  date DATE NOT NULL,
  due_date DATE,
  amount NUMERIC(14,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'Не оплачен',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

-- Select policy: only users with their user_id
CREATE POLICY "Users can view their invoices"
  ON public.invoices
  FOR SELECT
  USING (auth.uid() = user_id);

-- Insert policy: only allow own invoices
CREATE POLICY "Users can insert their own invoices"
  ON public.invoices
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Update policy: only allow updating own invoices
CREATE POLICY "Users can update their own invoices"
  ON public.invoices
  FOR UPDATE
  USING (auth.uid() = user_id);

-- Delete policy: only allow deleting own invoices
CREATE POLICY "Users can delete their own invoices"
  ON public.invoices
  FOR DELETE
  USING (auth.uid() = user_id);
