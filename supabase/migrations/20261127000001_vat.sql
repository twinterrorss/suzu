-- VAT on sales, expenses and invoices (Tax Code in force from 01.01.2026, art. 503).
-- Amounts include VAT; the VAT part is amount × rate / (100 + rate), rounded to a tiyn.
-- Mirror of src/utils/vat.ts. Records and invoices saved before this migration have no VAT fields
-- and stay valid. Rates: 16 basic, 10 and 5 reduced, 0 export, 'none' — without VAT.

-- Used by a CHECK constraint, so it stays executable by the roles that write invoices.
CREATE OR REPLACE FUNCTION public.vat_from_gross(p_amount numeric, p_rate text)
RETURNS numeric LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT CASE WHEN p_rate IN ('none','0') THEN 0::numeric
    WHEN p_rate IN ('16','10','5') THEN round(p_amount * p_rate::numeric / (100 + p_rate::numeric), 2)
  END
$$;

CREATE OR REPLACE FUNCTION public.validate_vat_records()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE record jsonb; payer boolean;
BEGIN
  IF NEW.name NOT IN ('sales','expenses') THEN RETURN NEW; END IF;
  SELECT p.vat_payer INTO payer FROM public.profiles p WHERE p.id = NEW.user_id;
  FOR record IN SELECT value FROM jsonb_array_elements(NEW.records) LOOP
    IF NOT (record ? 'vatRate' OR record ? 'vatAmount') THEN CONTINUE; END IF;
    IF jsonb_typeof(record->'vatRate') IS DISTINCT FROM 'string'
       OR record->>'vatRate' NOT IN ('16','10','5','0','none')
       OR jsonb_typeof(record->'vatAmount') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Запись %: некорректная ставка или сумма НДС', coalesce(record->>'id','без ID') USING ERRCODE = '23514';
    END IF;
    IF (record->>'vatAmount')::numeric <> public.vat_from_gross((record->>'amount')::numeric, record->>'vatRate') THEN
      RAISE EXCEPTION 'Запись %: сумма НДС не соответствует сумме и ставке', coalesce(record->>'id','без ID') USING ERRCODE = '23514';
    END IF;
    -- Only a VAT payer charges VAT on sales. A record kept verbatim stays valid
    -- after the company is deregistered.
    IF NEW.name = 'sales' AND record->>'vatRate' <> 'none' AND NOT coalesce(payer,false)
       AND NOT (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM jsonb_array_elements(OLD.records) o WHERE o.value = record)) THEN
      RAISE EXCEPTION 'НДС в продажах указывает только плательщик НДС. Отметьте постановку на учёт в реквизитах компании или выберите «Без НДС».' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_vat_records() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_vat_records BEFORE INSERT OR UPDATE OF records,name ON public.user_collections
  FOR EACH ROW EXECUTE FUNCTION public.validate_vat_records();

ALTER TABLE public.invoices
  ADD COLUMN vat_rate text,
  ADD COLUMN vat_amount numeric(14,2);
-- NULL-safe: a CHECK that evaluates to NULL would pass, so a half-filled pair is rejected explicitly.
ALTER TABLE public.invoices ADD CONSTRAINT invoices_vat CHECK (coalesce(
  (vat_rate IS NULL AND vat_amount IS NULL)
  OR (vat_rate IS NOT NULL AND vat_amount IS NOT NULL AND vat_rate IN ('16','10','5','0','none')
      AND vat_amount = public.vat_from_gross(amount, vat_rate)),
  false));

CREATE OR REPLACE FUNCTION public.validate_invoice_vat()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.vat_rate IS NOT NULL AND NEW.vat_rate <> 'none' AND NOT coalesce(
    (SELECT p.vat_payer FROM public.profiles p WHERE p.id = NEW.user_id), false) THEN
    RAISE EXCEPTION 'НДС в счёте указывает только плательщик НДС. Отметьте постановку на учёт в реквизитах компании или выберите «Без НДС».' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_invoice_vat() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_invoice_vat BEFORE INSERT OR UPDATE OF vat_rate, vat_amount, amount ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.validate_invoice_vat();
