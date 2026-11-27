-- Payroll calculations for several tax years instead of 2026 only.
-- MRP and MZP are set every year by the republican budget law; ОПВР rate by Social Code art. 251.
-- Mirror of src/lib/taxYears.ts: both tables must stay identical.
-- 2027: MRP 4 693 and MZP 110 000 are from the 2027–2029 budget bill (draft), ОПВР 4.5% is in force.
CREATE OR REPLACE FUNCTION public.tax_year_params(p_year integer)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_year
    WHEN 2026 THEN '{"mrp":4325,"mzp":85000,"opvr":0.035}'::jsonb
    WHEN 2027 THEN '{"mrp":4693,"mzp":110000,"opvr":0.045}'::jsonb
  END
$$;
REVOKE ALL ON FUNCTION public.tax_year_params(integer) FROM PUBLIC, anon, authenticated;

-- Server implementation of src/utils/kazakhstanTaxCalculations.ts: standard resident employee,
-- full month, general-regime legal entity. An input without "year" was saved before
-- calculations became year-aware and means 2026.
CREATE OR REPLACE FUNCTION public.calculate_salary(p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  salary numeric; prior_income numeric; field_name text; tax_year integer; params jsonb;
  mrp numeric; mzp numeric; opvr numeric;
  deduction boolean; pension_eligible boolean;
  pension numeric; medical numeric; taxable numeric; ordinary numeric;
  income_tax numeric; social numeric; social_tax numeric; employer_medical numeric;
  employer_pension numeric; deductions numeric;
BEGIN
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_input->'grossSalary') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Нужны исходные данные расчёта зарплаты' USING ERRCODE = '23514';
  END IF;
  IF p_input ? 'year' AND (jsonb_typeof(p_input->'year') IS DISTINCT FROM 'number'
     OR (p_input->>'year')::numeric NOT BETWEEN 1 AND 9999
     OR (p_input->>'year')::numeric <> trunc((p_input->>'year')::numeric)) THEN
    RAISE EXCEPTION 'Поддерживается расчёт за 2026–2027 годы' USING ERRCODE = '23514';
  END IF;
  tax_year := coalesce((p_input->>'year')::numeric::integer, 2026);
  params := public.tax_year_params(tax_year);
  IF params IS NULL THEN
    RAISE EXCEPTION 'Поддерживается расчёт за 2026–2027 годы' USING ERRCODE = '23514';
  END IF;
  mrp := (params->>'mrp')::numeric; mzp := (params->>'mzp')::numeric; opvr := (params->>'opvr')::numeric;
  FOREACH field_name IN ARRAY ARRAY['applyBasicDeduction','employerPensionEligible','hasDisability'] LOOP
    IF p_input ? field_name AND jsonb_typeof(p_input->field_name) IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Некорректный параметр расчёта: %', field_name USING ERRCODE = '23514';
    END IF;
  END LOOP;
  IF coalesce((p_input->>'hasDisability')::boolean,false) THEN
    RAISE EXCEPTION 'Льготные категории требуют отдельного расчёта' USING ERRCODE = '23514';
  END IF;
  IF p_input ? 'taxableIncomeYearToDate' AND jsonb_typeof(p_input->'taxableIncomeYearToDate') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Некорректный доход с начала года' USING ERRCODE = '23514';
  END IF;
  salary := (p_input->>'grossSalary')::numeric;
  prior_income := coalesce((p_input->>'taxableIncomeYearToDate')::numeric,0);
  -- 10^12 KZT is a conservative implementation limit shared with TypeScript:
  -- cent conversion and result serialization stay below binary Number limits.
  IF salary < 0 OR salary > 1000000000000 OR salary <> round(salary,2)
     OR prior_income < 0 OR prior_income > 1000000000000 OR prior_income <> round(prior_income,2) THEN
    RAISE EXCEPTION 'Доход должен быть неотрицательной суммой с точностью до тиына' USING ERRCODE = '23514';
  END IF;
  deduction := coalesce((p_input->>'applyBasicDeduction')::boolean,true);
  pension_eligible := coalesce((p_input->>'employerPensionEligible')::boolean,true);
  pension := round(least(salary,50*mzp)*0.10,2);
  medical := round(least(salary,20*mzp)*0.02,2);
  taxable := round(greatest(0,salary-pension-medical-CASE WHEN deduction THEN 30*mrp ELSE 0 END),2);
  IF prior_income + taxable > 1000000000000 THEN
    RAISE EXCEPTION 'Накопленный доход превышает поддерживаемый предел' USING ERRCODE = '23514';
  END IF;
  ordinary := least(taxable,greatest(0,8500*mrp-prior_income));
  income_tax := round(ordinary*0.10+(taxable-ordinary)*0.15,2);
  social := CASE WHEN salary=0 THEN 0 ELSE round(least(greatest(salary-pension,mzp),7*mzp)*0.05,2) END;
  social_tax := CASE WHEN salary=0 THEN 0 ELSE round(greatest(salary-pension-medical,14*mrp)*0.06,2) END;
  employer_medical := round(least(salary,40*mzp)*0.03,2);
  employer_pension := CASE WHEN salary=0 OR NOT pension_eligible THEN 0 ELSE round(least(greatest(salary,mzp),50*mzp)*opvr,2) END;
  deductions := round(pension+income_tax+medical,2);
  RETURN jsonb_build_object('grossSalary',salary,'pensionContribution',pension,'incomeTax',income_tax,
    'socialTax',social_tax,'socialContributions',social,'osmsContribution',medical,
    'employerOsms',employer_medical,'employerPension',employer_pension,'totalDeductions',deductions,
    'netSalary',round(salary-deductions,2),'taxableIncome',taxable,'year',tax_year);
END $$;
REVOKE ALL ON FUNCTION public.calculate_salary(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_financial_calculations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  record jsonb; old_record jsonb; entry jsonb; expected jsonb; input jsonb;
  field_name text; employee_id text; income_key text; opening numeric; prior_income numeric;
  period_parts text[]; period_year integer;
  totals jsonb := '{}'::jsonb; openings jsonb := '{}'::jsonb;
  periods text[] := ARRAY[]::text[];
  reopened_ids text[] := ARRAY[]::text[];
  months text[] := ARRAY['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
BEGIN
  -- Validate the JSON shape before any cast, including clients that bypass UI.
  PERFORM public.validate_collection_records(NEW.name,NEW.records);
  IF NEW.name = 'tax_calculations' THEN
    FOR record IN SELECT value FROM jsonb_array_elements(NEW.records) LOOP
      -- A record kept verbatim was validated when it was written (or is a legacy
      -- snapshot); it stays valid if a year's indicators are corrected later.
      IF TG_OP = 'UPDATE' AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(OLD.records) r WHERE r.value = record
      ) THEN CONTINUE; END IF;
      IF NOT record ? 'calculation_input' THEN
        RAISE EXCEPTION 'Для сохранения расчёта нужны его исходные параметры. Рассчитайте заново.' USING ERRCODE = '23514';
      END IF;
      period_parts := regexp_match(record->>'calculation_period','^([0-9]{4})-(0[1-9]|1[0-2])(-01)?$');
      IF period_parts IS NULL THEN
        RAISE EXCEPTION 'Выберите месяц расчёта' USING ERRCODE = '23514';
      END IF;
      expected := public.calculate_salary(record->'calculation_input');
      IF (expected->>'year')::integer <> period_parts[1]::integer THEN
        RAISE EXCEPTION 'Год расчёта не совпадает с месяцем расчёта' USING ERRCODE = '23514';
      END IF;
      FOR field_name IN SELECT jsonb_object_keys(expected) LOOP
        IF record->field_name IS DISTINCT FROM expected->field_name THEN
          RAISE EXCEPTION 'Сумма % не соответствует серверному расчёту', field_name USING ERRCODE = '23514';
        END IF;
      END LOOP;
    END LOOP;
  ELSIF NEW.name = 'payroll' THEN
    IF TG_OP = 'UPDATE' THEN
      FOR old_record IN SELECT value FROM jsonb_array_elements(OLD.records) WHERE value->>'status' = 'Выплачено' LOOP
        SELECT value INTO record FROM jsonb_array_elements(NEW.records) WHERE value->>'id' = old_record->>'id';
        IF record IS NULL OR record->>'status' NOT IN ('Выплачено','Ожидается')
           OR (record - 'status') IS DISTINCT FROM (old_record - 'status') THEN
          RAISE EXCEPTION 'Выплаченную ведомость нельзя изменить или удалить. Сначала отдельно переведите её в статус «Ожидается».' USING ERRCODE = '23514';
        END IF;
        IF record->>'status' = 'Ожидается' THEN reopened_ids := array_append(reopened_ids,record->>'id'); END IF;
      END LOOP;
      IF cardinality(reopened_ids) > 0 THEN
        -- A reopening request may change statuses only. Preserve every other
        -- snapshot verbatim, including other legacy paid or already reopened
        -- records. This permits opening several old records one at a time.
        -- The next financial edit still goes through the complete calculation.
        IF jsonb_array_length(NEW.records) <> jsonb_array_length(OLD.records) OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(NEW.records) n WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(OLD.records) o
            WHERE o.value = n.value OR (
              o.value->>'status' = 'Выплачено' AND n.value->>'status' = 'Ожидается'
              AND (o.value - 'status') = (n.value - 'status')
            )
          )
        ) THEN
          RAISE EXCEPTION 'При открытии выплаченной ведомости меняйте только статус. Сохраните начисления отдельным действием.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END IF;
    END IF;
    -- Chronological order: year, then month. Progressive IIT accumulates within a year.
    FOR record IN SELECT value FROM jsonb_array_elements(NEW.records)
      ORDER BY split_part(value->>'period',' ',2), array_position(months,split_part(value->>'period',' ',1)) LOOP
      IF (record->>'totalSalary')::numeric > 1000000000000 THEN
        RAISE EXCEPTION 'Итоговая сумма превышает поддерживаемый предел' USING ERRCODE = '23514';
      END IF;
      period_parts := regexp_match(record->>'period','^(\S+) ([0-9]{4})$');
      IF period_parts IS NULL OR period_parts[1] <> ALL(months)
         OR public.tax_year_params(period_parts[2]::integer) IS NULL THEN
        RAISE EXCEPTION 'Ведомости поддерживаются за 2026–2027 годы' USING ERRCODE = '23514';
      END IF;
      period_year := period_parts[2]::integer;
      IF record->>'period' = ANY(periods) THEN
        RAISE EXCEPTION 'Ведомость за этот месяц уже существует' USING ERRCODE = '23514';
      END IF;
      periods := array_append(periods,record->>'period');
      FOR entry IN SELECT value FROM jsonb_array_elements(record->'employeeEntries') LOOP
        employee_id := entry->>'id';
        income_key := employee_id || ':' || period_year;
        opening := coalesce((entry->>'openingTaxableIncome')::numeric,0);
        IF openings ? income_key AND (openings->>income_key)::numeric <> opening THEN
          RAISE EXCEPTION 'Начальный доход сотрудника должен совпадать во всех ведомостях года' USING ERRCODE = '23514';
        END IF;
        openings := jsonb_set(openings,ARRAY[income_key],to_jsonb(opening),true);
        prior_income := coalesce((totals->>income_key)::numeric,0);
        input := jsonb_build_object('grossSalary',entry->'grossSalary','year',period_year,
          'applyBasicDeduction',coalesce(entry->'applyBasicDeduction','true'::jsonb),
          'taxableIncomeYearToDate',prior_income+opening);
        expected := public.calculate_salary(input);
        IF entry->'taxes' IS DISTINCT FROM expected->'totalDeductions'
           OR entry->'netSalary' IS DISTINCT FROM expected->'netSalary'
           OR (entry ? 'taxableIncome' AND entry->'taxableIncome' IS DISTINCT FROM expected->'taxableIncome') THEN
          RAISE EXCEPTION 'Ведомость % не соответствует серверному расчёту зарплаты', record->>'period' USING ERRCODE = '23514';
        END IF;
        IF record->>'status' <> 'Отменено' THEN
          IF prior_income + (expected->>'taxableIncome')::numeric > 1000000000000 THEN
            RAISE EXCEPTION 'Накопленный доход превышает поддерживаемый предел' USING ERRCODE = '23514';
          END IF;
          totals := jsonb_set(totals,ARRAY[income_key],to_jsonb(prior_income+(expected->>'taxableIncome')::numeric),true);
        END IF;
      END LOOP;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_financial_calculations() FROM PUBLIC, anon, authenticated;

DROP FUNCTION public.calculate_salary_2026(jsonb);
