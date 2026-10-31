-- Validate writes inside PostgreSQL, including requests that bypass React forms.
-- Existing records are not rewritten; invalid updates fail atomically.
CREATE OR REPLACE FUNCTION public.validate_collection_records(p_name text, p_records jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  schema_fields jsonb;
  item jsonb;
  field_name text;
  field_rule jsonb;
  field_value jsonb;
  text_value text;
  number_value numeric;
  valid boolean;
  entry_count integer;
  gross numeric;
  deductions numeric;
  net numeric;
BEGIN
  IF jsonb_typeof(p_records) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Некорректный список записей: %', p_name USING ERRCODE = '23514';
  END IF;

  schema_fields := CASE p_name
    WHEN 'sales' THEN '{"invoiceNumber":"text","client":"text","date":"date","amount":"positive","status":["оплачено","ожидание"],"paymentMethod":["Банк","Наличные"]}'::jsonb
    WHEN 'expenses' THEN '{"title":"text","category":"text","date":"date","amount":"positive","status":["оплачено","ожидание"]}'::jsonb
    WHEN 'transactions' THEN '{"description":"text","category":"text","date":"date","amount":"positive","type":["income","expense"],"paymentMethod":"text"}'::jsonb
    WHEN 'employees' THEN '{"name":"text","salary":"nonnegative","hireDate":"date","position":"string","employmentType":"string","avatarText":"string"}'::jsonb
    WHEN 'inventory' THEN '{"code":"text","name":"text","category":"text","quantity":"nonnegative","price":"positive","value":"nonnegative","color":"string","status":["В наличии","Мало","Нет в наличии"]}'::jsonb
    WHEN 'payroll' THEN '{"period":"text","employees":"integer","totalSalary":"nonnegative","taxes":"nonnegative","netPayout":"nonnegative","employeeEntries":"array","status":["Выплачено","Ожидается","Отменено"]}'::jsonb
    WHEN 'payroll_entries' THEN '{"name":"text","position":"string","grossSalary":"nonnegative","taxes":"nonnegative","netSalary":"nonnegative"}'::jsonb
    WHEN 'tax_calculations' THEN '{"calculation_period":"text","created_at":"text","updated_at":"text","year":"integer","grossSalary":"nonnegative","pensionContribution":"nonnegative","incomeTax":"nonnegative","socialTax":"nonnegative","socialContributions":"nonnegative","osmsContribution":"nonnegative","employerOsms":"nonnegative","employerPension":"nonnegative","totalDeductions":"nonnegative","netSalary":"nonnegative","taxableIncome":"nonnegative"}'::jsonb
    WHEN 'powers_of_attorney' THEN '{"number":"text","recipient":"text","goods":"text","date":"date","expiryDate":"date","recipientType":["individual","organization"]}'::jsonb
    ELSE NULL
  END;
  IF schema_fields IS NULL THEN
    RAISE EXCEPTION 'Неизвестный раздел: %', p_name USING ERRCODE = '23514';
  END IF;
  schema_fields := schema_fields || '{"id":"text"}'::jsonb;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_records) AS r(value)
             GROUP BY value->>'id' HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Повторяющиеся идентификаторы записей: %', p_name USING ERRCODE = '23514';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_records) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Некорректная запись: %', p_name USING ERRCODE = '23514';
    END IF;
    FOR field_name, field_rule IN SELECT key, value FROM jsonb_each(schema_fields) LOOP
      field_value := item->field_name;
      text_value := item->>field_name;
      valid := false;
      IF jsonb_typeof(field_rule) = 'array' THEN
        valid := jsonb_typeof(field_value) = 'string' AND field_rule @> jsonb_build_array(field_value);
      ELSIF field_rule #>> '{}' IN ('positive', 'nonnegative', 'integer') THEN
        IF jsonb_typeof(field_value) = 'number' THEN
          number_value := text_value::numeric;
          valid := number_value >= 0 AND number_value <= 9007199254740991;
          IF field_rule #>> '{}' = 'positive' THEN valid := valid AND number_value > 0; END IF;
          IF field_rule #>> '{}' = 'integer' THEN valid := valid AND number_value = trunc(number_value); END IF;
        END IF;
      ELSIF field_rule #>> '{}' = 'array' THEN
        valid := jsonb_typeof(field_value) = 'array';
      ELSIF jsonb_typeof(field_value) = 'string' THEN
        valid := field_rule #>> '{}' = 'string' OR length(btrim(text_value)) > 0;
        IF field_rule #>> '{}' = 'date' THEN
          BEGIN
            IF text_value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
              PERFORM make_date(substr(text_value,1,4)::int,substr(text_value,6,2)::int,substr(text_value,9,2)::int);
            ELSIF text_value ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{4}$' THEN
              PERFORM make_date(substr(text_value,7,4)::int,substr(text_value,4,2)::int,substr(text_value,1,2)::int);
            ELSE valid := false;
            END IF;
          EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN valid := false;
          END;
        END IF;
      END IF;
      IF valid IS NOT TRUE THEN
        RAISE EXCEPTION 'Раздел %, запись %: некорректное поле %', p_name, coalesce(item->>'id','без ID'), field_name USING ERRCODE = '23514';
      END IF;
    END LOOP;

    IF p_name = 'inventory' AND abs((item->>'value')::numeric - round((item->>'quantity')::numeric * (item->>'price')::numeric,2)) > 0.01 THEN
      RAISE EXCEPTION 'Стоимость товара не соответствует количеству и цене' USING ERRCODE = '23514';
    ELSIF p_name = 'payroll_entries' THEN
      IF abs((item->>'grossSalary')::numeric - (item->>'taxes')::numeric - (item->>'netSalary')::numeric) > 0.01 THEN
        RAISE EXCEPTION 'Сумма к выплате не соответствует начислениям и удержаниям' USING ERRCODE = '23514';
      END IF;
      IF item ? 'openingTaxableIncome' THEN
        IF jsonb_typeof(item->'openingTaxableIncome') IS DISTINCT FROM 'number' THEN
          RAISE EXCEPTION 'Некорректный начальный доход' USING ERRCODE = '23514';
        END IF;
        IF (item->>'openingTaxableIncome')::numeric < 0 OR (item->>'openingTaxableIncome')::numeric > 9007199254740991 THEN
          RAISE EXCEPTION 'Некорректный начальный доход' USING ERRCODE = '23514';
        END IF;
      END IF;
      IF item ? 'applyBasicDeduction' AND jsonb_typeof(item->'applyBasicDeduction') IS DISTINCT FROM 'boolean' THEN
        RAISE EXCEPTION 'Некорректный признак вычета' USING ERRCODE = '23514';
      END IF;
    ELSIF p_name = 'payroll' THEN
      PERFORM public.validate_collection_records('payroll_entries', item->'employeeEntries');
      SELECT count(*), coalesce(sum((value->>'grossSalary')::numeric),0),
        coalesce(sum((value->>'taxes')::numeric),0), coalesce(sum((value->>'netSalary')::numeric),0)
        INTO entry_count, gross, deductions, net FROM jsonb_array_elements(item->'employeeEntries');
      IF (item->>'employees')::numeric <> entry_count
         OR abs((item->>'totalSalary')::numeric - round(gross,2)) > 0.01
         OR abs((item->>'taxes')::numeric - round(deductions,2)) > 0.01
         OR abs((item->>'netPayout')::numeric - round(net,2)) > 0.01 THEN
        RAISE EXCEPTION 'Итоги ведомости не соответствуют записям сотрудников' USING ERRCODE = '23514';
      END IF;
    ELSIF p_name = 'tax_calculations' THEN
      IF abs((item->>'totalDeductions')::numeric - (item->>'pensionContribution')::numeric - (item->>'incomeTax')::numeric - (item->>'osmsContribution')::numeric) > 0.01
         OR abs((item->>'netSalary')::numeric + (item->>'totalDeductions')::numeric - (item->>'grossSalary')::numeric) > 0.01 THEN
        RAISE EXCEPTION 'Итоги налогового расчёта не соответствуют его составляющим' USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.validate_collection_records(text,jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_collection_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.validate_collection_records(NEW.name, NEW.records);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_collection_write() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS validate_collection ON public.user_collections;
CREATE TRIGGER validate_collection BEFORE INSERT OR UPDATE OF records, name ON public.user_collections
  FOR EACH ROW EXECUTE FUNCTION public.validate_collection_write();
