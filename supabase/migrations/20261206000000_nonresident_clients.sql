-- Clients that are non-residents of Kazakhstan: a foreign company or person has no БИН/ИИН unless it is
-- registered in Kazakhstan. The client keeps its country (ISO 3166 alpha-2, as in ЭСФ) and its tax number
-- in the country of residence; a БИН/ИИН is still required from residents.
ALTER TABLE public.clients ADD COLUMN country text NOT NULL DEFAULT 'KZ'
  CONSTRAINT clients_country_check CHECK (country ~ '^[A-Z]{2}$');
ALTER TABLE public.clients ADD COLUMN foreign_tax_id text NOT NULL DEFAULT ''
  CONSTRAINT clients_foreign_tax_id_check CHECK (length(foreign_tax_id) <= 50);
-- Existing rows were checked by the old rule; like it, the new one applies to future writes.
ALTER TABLE public.clients DROP CONSTRAINT clients_required_fields;
ALTER TABLE public.clients ADD CONSTRAINT clients_required_fields CHECK (
  length(btrim(name)) > 0
  AND (bin_iin ~ '^[0-9]{12}$' OR (country <> 'KZ' AND bin_iin = ''))
  AND type IN ('too','ip','ao','private','other')
  AND (type <> 'other' OR length(btrim(other_type)) > 0)
) NOT VALID;
