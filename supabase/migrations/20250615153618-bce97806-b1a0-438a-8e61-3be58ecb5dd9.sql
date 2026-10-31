
-- Create a 'clients' table for client management
CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type text NOT NULL, -- 'company' or 'person'
  name text NOT NULL,
  bin_iin text NOT NULL, -- БИН or ИИН
  contact_person text,
  email text,
  phone text,
  address text,
  notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;

-- Allow users to manage only their own clients
CREATE POLICY "Users can manage their own clients" ON public.clients
  USING (user_id = auth.uid());

CREATE POLICY "Users can insert their own clients" ON public.clients
  FOR INSERT WITH CHECK (user_id = auth.uid());
