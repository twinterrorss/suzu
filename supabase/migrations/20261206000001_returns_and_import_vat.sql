-- Sales and expenses may be returns, and an expense may be VAT paid on import. Mirror of src/lib/returns.ts
-- and src/utils/vat.ts:
--   isReturn  — true only: goods returned by the buyer or to the supplier; the amount stays positive and
--               counts with a minus in taxes and reports;
--   importVat — true only, on expenses: the whole amount is VAT paid at customs or for goods from the EAEU,
--               without a rate (it goes to 300.00.016), and customsValue is its non-negative base.
CREATE OR REPLACE FUNCTION public.validate_return_and_import_records()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE record jsonb;
BEGIN
  IF NEW.name NOT IN ('sales','expenses') THEN RETURN NEW; END IF;
  FOR record IN SELECT value FROM jsonb_array_elements(NEW.records) LOOP
    IF record ? 'isReturn' AND record->'isReturn' IS DISTINCT FROM 'true'::jsonb THEN
      RAISE EXCEPTION 'Запись %: признак возврата задаётся только значением true', coalesce(record->>'id','без ID') USING ERRCODE = '23514';
    END IF;
    IF record ? 'customsValue' AND NOT record ? 'importVat' THEN
      RAISE EXCEPTION 'Запись %: таможенная стоимость указывается только у НДС на импорт', coalesce(record->>'id','без ID') USING ERRCODE = '23514';
    END IF;
    IF NOT record ? 'importVat' THEN CONTINUE; END IF;
    IF NEW.name <> 'expenses' OR record->'importVat' IS DISTINCT FROM 'true'::jsonb THEN
      RAISE EXCEPTION 'Запись %: НДС на импорт бывает только у расходов и задаётся значением true', coalesce(record->>'id','без ID') USING ERRCODE = '23514';
    END IF;
    IF record ? 'vatRate' OR record ? 'vatAmount' THEN
      RAISE EXCEPTION 'Запись %: у НДС на импорт нет ставки — вся сумма является НДС', coalesce(record->>'id','без ID') USING ERRCODE = '23514';
    END IF;
    IF record ? 'customsValue' AND (jsonb_typeof(record->'customsValue') IS DISTINCT FROM 'number'
       OR (record->>'customsValue')::numeric < 0 OR (record->>'customsValue')::numeric <> round((record->>'customsValue')::numeric, 2)) THEN
      RAISE EXCEPTION 'Запись %: таможенная стоимость — неотрицательная сумма с точностью до тиына', coalesce(record->>'id','без ID') USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_return_and_import_records() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_return_and_import_records BEFORE INSERT OR UPDATE OF records,name ON public.user_collections
  FOR EACH ROW EXECUTE FUNCTION public.validate_return_and_import_records();
