-- Electronic invoices ЭСФ (stage 6.1): a user collection like contracts, so it is covered by
-- backups, RLS, the audit trail and revision conflicts. Mirror of src/utils/esf.ts. The collection
-- validator below is the 20261127000003 version with the 'esf' and 'esf_items' schemas and checks added.
-- Sending through the IS ESF API (stage 6.2) adds the statuses sent/failed and optional esfId,
-- remoteStatus and lastError.
ALTER TABLE public.user_collections DROP CONSTRAINT user_collections_name_check;
ALTER TABLE public.user_collections ADD CONSTRAINT user_collections_name_check CHECK (
  name IN ('sales','transactions','expenses','employees','inventory','payroll','tax_calculations','powers_of_attorney','declarations','contracts','esf'));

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
    WHEN 'contracts' THEN '{"number":"text","date":"date","direction":["sale","purchase"],"type":["supply","services","works","lease","other"],"status":["draft","active","completed","terminated"],"counterparty":"text","counterpartyKind":["legal","ip","individual"],"counterpartyBinIin":"string","counterpartyAddress":"string","counterpartySignerPosition":"string","counterpartySigner":"string","counterpartyRepresentative":"string","counterpartyBasis":"string","counterpartyBank":"string","counterpartyBik":"string","counterpartyIban":"string","companySignerPosition":"string","companySigner":"string","companyRepresentative":"string","companyBasis":"string","language":["ru","kk","both"],"counterpartyNameKk":"string","counterpartyPositionKk":"string","counterpartyBasisKk":"string","companyPositionKk":"string","companyBasisKk":"string","subjectKk":"string","notesKk":"string","subject":"text","amount":"nonnegative","vatRate":["16","10","5","0","none"],"vatAmount":"nonnegative","startDate":"date","endDate":"string","paymentDays":"integer","prepaymentPercent":"integer","city":"string","notes":"string","updatedAt":"text"}'::jsonb
    WHEN 'esf' THEN '{"num":"text","date":"date","turnoverDate":"date","status":["draft","exported","sent","registered","failed","revoked"],"registrationNumber":"string","saleId":"string","contractId":"string","customerKind":["legal","ip","individual","retail","nonresident"],"customerName":"string","customerBinIin":"string","customerAddress":"string","customerCountry":"string","contractNumber":"string","contractDate":"string","paymentForm":["NON_CASH","CASH"],"deliveryDocNumber":"string","deliveryDocDate":"string","destination":"string","addInf":"string","items":"array","updatedAt":"text"}'::jsonb
    WHEN 'esf_items' THEN '{"origin":["1","2","3","4","5","6"],"description":"text","unit":"string","quantity":"positive","unitPrice":"nonnegative","vatRate":["16","10","5","0","none"]}'::jsonb
    WHEN 'declarations' THEN '{"form":["910.00","300.00","200.00","100.00"],"year":"integer","period":"integer","kind":["initial","regular","additional","notice","liquidation"],"status":["draft","submitted"],"updatedAt":"text","data":"object"}'::jsonb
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

  -- An ESF number is the seller's sequential number: unique within the account.
  IF p_name = 'esf' AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_records) AS r(value)
             GROUP BY value->>'num' HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Повторяющиеся номера ЭСФ' USING ERRCODE = '23514';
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
      ELSIF field_rule #>> '{}' = 'object' THEN
        valid := jsonb_typeof(field_value) = 'object';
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
    ELSIF p_name = 'declarations' THEN
      -- Supported tax years only.
      -- Range checks first: the casts below must not overflow integer.
      IF (item->>'year')::numeric NOT BETWEEN 2000 AND 2100 OR (item->>'period')::numeric NOT BETWEEN 1 AND 12 THEN
        RAISE EXCEPTION 'Декларация %: неподдерживаемый налоговый период', coalesce(item->>'id','без ID') USING ERRCODE = '23514';
      END IF;
      -- 910.00 is filed for a half-year, 300.00 and 200.00 for a quarter, 100.00 for a year (period 1).
      IF public.tax_year_params((item->>'year')::integer) IS NULL
         OR (item->>'period')::integer > (CASE item->>'form' WHEN '910.00' THEN 2 WHEN '100.00' THEN 1 ELSE 4 END) THEN
        RAISE EXCEPTION 'Декларация %: неподдерживаемый налоговый период', coalesce(item->>'id','без ID') USING ERRCODE = '23514';
      END IF;
      IF length((item->'data')::text) > 200000 THEN
        RAISE EXCEPTION 'Декларация %: слишком много данных', coalesce(item->>'id','без ID') USING ERRCODE = '23514';
      END IF;
    ELSIF p_name = 'contracts' THEN
      -- Dates are ISO; an empty end date means «until the obligations are fulfilled».
      -- try_iso_date never raises, so the order in which PostgreSQL evaluates the operands does not matter.
      IF public.try_iso_date(item->>'date') IS NULL OR public.try_iso_date(item->>'startDate') IS NULL
         OR (item->>'endDate' <> '' AND (public.try_iso_date(item->>'endDate') IS NULL
             OR public.try_iso_date(item->>'endDate') < public.try_iso_date(item->>'startDate'))) THEN
        RAISE EXCEPTION 'Договор %: некорректный срок действия', coalesce(item->>'number','без номера') USING ERRCODE = '23514';
      END IF;
      IF item->>'counterpartyBinIin' !~ '^([0-9]{12})?$' OR item->>'counterpartyIban' !~ '^(KZ[0-9]{2}[0-9A-Z]{16})?$'
         OR item->>'counterpartyBik' !~ '^([A-Z0-9]{8}([A-Z0-9]{3})?)?$' THEN
        RAISE EXCEPTION 'Договор %: некорректные реквизиты контрагента', coalesce(item->>'number','без номера') USING ERRCODE = '23514';
      END IF;
      IF (item->>'paymentDays')::numeric > 3650 OR (item->>'prepaymentPercent')::numeric > 100 THEN
        RAISE EXCEPTION 'Договор %: некорректные условия оплаты', coalesce(item->>'number','без номера') USING ERRCODE = '23514';
      END IF;
      IF (item->>'vatAmount')::numeric <> public.vat_from_gross((item->>'amount')::numeric, item->>'vatRate') THEN
        RAISE EXCEPTION 'Договор %: сумма НДС не соответствует сумме и ставке', coalesce(item->>'number','без номера') USING ERRCODE = '23514';
      END IF;
      IF length(item::text) > 40000 THEN
        RAISE EXCEPTION 'Договор %: слишком много данных', coalesce(item->>'number','без номера') USING ERRCODE = '23514';
      END IF;
    ELSIF p_name = 'esf' THEN
      IF item->>'num' !~ '^[0-9]{1,30}$' THEN
        RAISE EXCEPTION 'ЭСФ %: номер — только цифры', coalesce(item->>'id','без ID') USING ERRCODE = '23514';
      END IF;
      -- try_iso_date never raises, so the order in which PostgreSQL evaluates the operands does not matter.
      IF public.try_iso_date(item->>'date') IS NULL OR public.try_iso_date(item->>'turnoverDate') IS NULL
         OR (item->>'contractDate' <> '' AND public.try_iso_date(item->>'contractDate') IS NULL)
         OR (item->>'deliveryDocDate' <> '' AND public.try_iso_date(item->>'deliveryDocDate') IS NULL) THEN
        RAISE EXCEPTION 'ЭСФ № %: некорректная дата', item->>'num' USING ERRCODE = '23514';
      END IF;
      IF item->>'customerBinIin' !~ '^([0-9]{12})?$' OR item->>'customerCountry' !~ '^[A-Z]{2}$'
         OR ((item->>'contractNumber' = '') <> (item->>'contractDate' = ''))
         OR ((item->>'deliveryDocNumber' = '') <> (item->>'deliveryDocDate' = '')) THEN
        RAISE EXCEPTION 'ЭСФ № %: некорректные реквизиты', item->>'num' USING ERRCODE = '23514';
      END IF;
      IF item->>'status' = 'registered' AND btrim(item->>'registrationNumber') = '' THEN
        RAISE EXCEPTION 'ЭСФ № %: нет регистрационного номера', item->>'num' USING ERRCODE = '23514';
      END IF;
      -- Optional fields of sending through the IS ESF API (stage 6.2).
      IF (item ? 'esfId' AND (jsonb_typeof(item->'esfId') IS DISTINCT FROM 'string' OR item->>'esfId' !~ '^[0-9]{0,20}$'))
         OR (item ? 'remoteStatus' AND (jsonb_typeof(item->'remoteStatus') IS DISTINCT FROM 'string' OR item->>'remoteStatus' !~ '^[A-Z_]{0,64}$'))
         OR (item ? 'lastError' AND (jsonb_typeof(item->'lastError') IS DISTINCT FROM 'string' OR length(item->>'lastError') > 4000))
         OR (item->>'status' = 'sent' AND coalesce(item->>'esfId','') = '') THEN
        RAISE EXCEPTION 'ЭСФ № %: некорректные сведения об отправке', item->>'num' USING ERRCODE = '23514';
      END IF;
      IF jsonb_array_length(item->'items') NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'ЭСФ № %: от 1 до 200 строк', item->>'num' USING ERRCODE = '23514';
      END IF;
      PERFORM public.validate_collection_records('esf_items', item->'items');
      IF length(item::text) > 200000 THEN
        RAISE EXCEPTION 'ЭСФ № %: слишком много данных', item->>'num' USING ERRCODE = '23514';
      END IF;
    ELSIF p_name IN ('sales','expenses') THEN
      -- Optional link to a contract; a missing contract is shown as such, not rejected,
      -- so collections can be restored in any order.
      IF item ? 'contractId' AND (jsonb_typeof(item->'contractId') IS DISTINCT FROM 'string'
         OR length(item->>'contractId') NOT BETWEEN 1 AND 64) THEN
        RAISE EXCEPTION 'Раздел %, запись %: некорректная ссылка на договор', p_name, coalesce(item->>'id','без ID') USING ERRCODE = '23514';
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
