-- Company requisites and tax status of the account owner.
-- Mirrors src/lib/companyRequisites.ts. All fields are optional so the profile
-- can be filled gradually, but every filled value must be valid.

CREATE OR REPLACE FUNCTION public.is_valid_bin_iin(p_value text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE control integer := 0; i integer;
BEGIN
  IF p_value IS NULL OR p_value !~ '^[0-9]{12}$' THEN RETURN false; END IF;
  FOR i IN 1..11 LOOP control := control + i * substr(p_value,i,1)::integer; END LOOP;
  control := control % 11;
  IF control = 10 THEN
    control := 0;
    FOR i IN 1..11 LOOP
      control := control + ((i + 1) % 11 + 1) * substr(p_value,i,1)::integer;
    END LOOP;
    control := control % 11;
  END IF;
  RETURN control <> 10 AND control = substr(p_value,12,1)::integer;
END $$;

CREATE OR REPLACE FUNCTION public.is_valid_kz_iban(p_value text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE rearranged text; remainder integer := 0; ch text; code text; i integer; j integer;
BEGIN
  IF p_value IS NULL OR p_value !~ '^KZ[0-9]{2}[0-9A-Z]{16}$' THEN RETURN false; END IF;
  rearranged := substr(p_value,5) || substr(p_value,1,4);
  FOR i IN 1..length(rearranged) LOOP
    ch := substr(rearranged,i,1);
    code := CASE WHEN ch ~ '[0-9]' THEN ch ELSE (ascii(ch) - 55)::text END;
    FOR j IN 1..length(code) LOOP
      remainder := (remainder * 10 + substr(code,j,1)::integer) % 97;
    END LOOP;
  END LOOP;
  RETURN remainder = 1;
END $$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS entity_type text,
  ADD COLUMN IF NOT EXISTS bin_iin text,
  ADD COLUMN IF NOT EXISTS tax_regime text,
  ADD COLUMN IF NOT EXISTS vat_payer boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vat_registration_date date,
  ADD COLUMN IF NOT EXISTS oked text,
  ADD COLUMN IF NOT EXISTS kbe text,
  ADD COLUMN IF NOT EXISTS legal_address text,
  ADD COLUMN IF NOT EXISTS director_name text,
  ADD COLUMN IF NOT EXISTS chief_accountant_name text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS bik text,
  ADD COLUMN IF NOT EXISTS iban text;

-- NOT VALID: a historical over-long organization name must not block the
-- upgrade; every new write is still checked. The validators stay executable
-- by PUBLIC because the constraint runs with the writing role's privileges.
ALTER TABLE public.profiles ADD CONSTRAINT profiles_company_requisites CHECK (
  (entity_type IS NULL OR entity_type IN ('too','ao','ip','other'))
  AND (bin_iin IS NULL OR public.is_valid_bin_iin(bin_iin))
  AND (tax_regime IS NULL OR tax_regime IN ('general','simplified','mobile_app','farm'))
  -- Mobile-app and farm special regimes are only for individual entrepreneurs.
  AND (tax_regime IS NULL OR tax_regime NOT IN ('mobile_app','farm') OR entity_type = 'ip')
  AND NOT (vat_payer AND tax_regime = 'mobile_app')
  AND (vat_registration_date IS NULL OR (vat_payer AND isfinite(vat_registration_date)))
  AND (oked IS NULL OR oked ~ '^[0-9]{5}$')
  AND (kbe IS NULL OR kbe ~ '^[12][1-9]$')
  AND (bik IS NULL OR bik ~ '^[A-Z]{4}KZ[A-Z0-9]{2}([A-Z0-9]{3})?$')
  AND (iban IS NULL OR public.is_valid_kz_iban(iban))
  AND coalesce(length(organization_name),0) <= 500
  AND coalesce(length(legal_address),0) <= 500
  AND coalesce(length(director_name),0) <= 500
  AND coalesce(length(chief_accountant_name),0) <= 500
  AND coalesce(length(phone),0) <= 500
  AND coalesce(length(bank_name),0) <= 500
) NOT VALID;
