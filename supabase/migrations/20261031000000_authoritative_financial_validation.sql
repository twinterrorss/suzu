-- Existing data is kept. NOT VALID constraints enforce future writes without
-- rewriting or rejecting an upgrade because of historical invalid rows.
ALTER TABLE public.clients ADD CONSTRAINT clients_required_fields CHECK (
  length(btrim(name)) > 0 AND bin_iin ~ '^[0-9]{12}$'
  AND type IN ('too','ip','ao','private','other')
  AND (type <> 'other' OR length(btrim(other_type)) > 0)
) NOT VALID;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_valid_fields CHECK (
  length(btrim(number)) > 0 AND length(btrim(client)) > 0
  AND amount > 0 AND amount::text NOT IN ('NaN','Infinity','-Infinity')
  AND status IN ('Не оплачен','Оплачен')
  AND isfinite(date) AND (due_date IS NULL OR (isfinite(due_date) AND due_date >= date))
) NOT VALID;
ALTER TABLE public.chart_of_accounts ADD CONSTRAINT accounts_valid_fields CHECK (
  length(btrim(account_code)) > 0 AND length(btrim(account_name)) > 0
  AND account_type IN ('Assets','Liabilities','Equity','Revenue','Expenses')
  AND parent_account_id IS DISTINCT FROM id
) NOT VALID;

CREATE OR REPLACE FUNCTION public.validate_account_parent()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.parent_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts a WHERE a.id = NEW.parent_account_id AND a.user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Родительский счёт должен принадлежать этому пользователю' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_account_parent() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_account_parent BEFORE INSERT OR UPDATE ON public.chart_of_accounts
  FOR EACH ROW EXECUTE FUNCTION public.validate_account_parent();

-- This is a server implementation of the existing, limited 2026 calculation.
-- It does not constitute accountant approval or support for other tax regimes.
CREATE OR REPLACE FUNCTION public.calculate_salary_2026(p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  salary numeric; prior_income numeric; field_name text;
  deduction boolean; pension_eligible boolean;
  pension numeric; medical numeric; taxable numeric; ordinary numeric;
  income_tax numeric; social numeric; social_tax numeric; employer_medical numeric;
  employer_pension numeric; deductions numeric;
BEGIN
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_input->'grossSalary') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Нужны исходные данные расчёта зарплаты' USING ERRCODE = '23514';
  END IF;
  IF p_input ? 'year' AND p_input->'year' IS DISTINCT FROM '2026'::jsonb THEN
    RAISE EXCEPTION 'Поддерживается расчёт за 2026 год' USING ERRCODE = '23514';
  END IF;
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
  pension := round(least(salary,4250000)*0.10,2);
  medical := round(least(salary,20*85000)*0.02,2);
  taxable := round(greatest(0,salary-pension-medical-CASE WHEN deduction THEN 30*4325 ELSE 0 END),2);
  IF prior_income + taxable > 1000000000000 THEN
    RAISE EXCEPTION 'Накопленный доход превышает поддерживаемый предел' USING ERRCODE = '23514';
  END IF;
  ordinary := least(taxable,greatest(0,8500*4325-prior_income));
  income_tax := round(ordinary*0.10+(taxable-ordinary)*0.15,2);
  social := CASE WHEN salary=0 THEN 0 ELSE round(least(greatest(salary-pension,85000),7*85000)*0.05,2) END;
  social_tax := CASE WHEN salary=0 THEN 0 ELSE round(greatest(salary-pension-medical,14*4325)*0.06,2) END;
  employer_medical := round(least(salary,40*85000)*0.03,2);
  employer_pension := CASE WHEN salary=0 OR NOT pension_eligible THEN 0 ELSE round(least(greatest(salary,85000),50*85000)*0.035,2) END;
  deductions := round(pension+income_tax+medical,2);
  RETURN jsonb_build_object('grossSalary',salary,'pensionContribution',pension,'incomeTax',income_tax,
    'socialTax',social_tax,'socialContributions',social,'osmsContribution',medical,
    'employerOsms',employer_medical,'employerPension',employer_pension,'totalDeductions',deductions,
    'netSalary',round(salary-deductions,2),'taxableIncome',taxable,'year',2026);
END $$;
REVOKE ALL ON FUNCTION public.calculate_salary_2026(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_financial_calculations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  record jsonb; old_record jsonb; entry jsonb; expected jsonb; input jsonb;
  field_name text; employee_id text; opening numeric; prior_income numeric;
  totals jsonb := '{}'::jsonb; openings jsonb := '{}'::jsonb;
  periods text[] := ARRAY[]::text[];
  reopened_ids text[] := ARRAY[]::text[];
  months text[] := ARRAY['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
BEGIN
  -- Validate the JSON shape before any cast, including clients that bypass UI.
  PERFORM public.validate_collection_records(NEW.name,NEW.records);
  IF NEW.name = 'tax_calculations' THEN
    FOR record IN SELECT value FROM jsonb_array_elements(NEW.records) LOOP
      IF NOT record ? 'calculation_input' THEN
        -- Legacy snapshots are readable and can be retained unchanged, but cannot
        -- be newly inserted or edited without the original calculation inputs.
        IF TG_OP = 'UPDATE' AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(OLD.records) r WHERE r.value = record
        ) THEN CONTINUE; END IF;
        RAISE EXCEPTION 'Для сохранения расчёта нужны его исходные параметры. Рассчитайте заново.' USING ERRCODE = '23514';
      END IF;
      IF record->>'calculation_period' !~ '^2026-(0[1-9]|1[0-2])(-01)?$' THEN
        RAISE EXCEPTION 'Выберите месяц 2026 года' USING ERRCODE = '23514';
      END IF;
      expected := public.calculate_salary_2026(record->'calculation_input');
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
    FOR record IN SELECT value FROM jsonb_array_elements(NEW.records)
      ORDER BY array_position(months,split_part(value->>'period',' ',1)) LOOP
      IF (record->>'totalSalary')::numeric > 1000000000000 THEN
        RAISE EXCEPTION 'Итоговая сумма превышает поддерживаемый предел' USING ERRCODE = '23514';
      END IF;
      IF record->>'period' <> ALL(ARRAY(SELECT unnest(months) || ' 2026')) THEN
        RAISE EXCEPTION 'Ведомости поддерживаются за 2026 год' USING ERRCODE = '23514';
      END IF;
      IF record->>'period' = ANY(periods) THEN
        RAISE EXCEPTION 'Ведомость за этот месяц уже существует' USING ERRCODE = '23514';
      END IF;
      periods := array_append(periods,record->>'period');
      FOR entry IN SELECT value FROM jsonb_array_elements(record->'employeeEntries') LOOP
        employee_id := entry->>'id';
        opening := coalesce((entry->>'openingTaxableIncome')::numeric,0);
        IF openings ? employee_id AND (openings->>employee_id)::numeric <> opening THEN
          RAISE EXCEPTION 'Начальный доход сотрудника должен совпадать во всех ведомостях года' USING ERRCODE = '23514';
        END IF;
        openings := jsonb_set(openings,ARRAY[employee_id],to_jsonb(opening),true);
        prior_income := coalesce((totals->>employee_id)::numeric,0);
        input := jsonb_build_object('grossSalary',entry->'grossSalary','year',2026,
          'applyBasicDeduction',coalesce(entry->'applyBasicDeduction','true'::jsonb),
          'taxableIncomeYearToDate',prior_income+opening);
        expected := public.calculate_salary_2026(input);
        IF entry->'taxes' IS DISTINCT FROM expected->'totalDeductions'
           OR entry->'netSalary' IS DISTINCT FROM expected->'netSalary'
           OR (entry ? 'taxableIncome' AND entry->'taxableIncome' IS DISTINCT FROM expected->'taxableIncome') THEN
          RAISE EXCEPTION 'Ведомость % не соответствует серверному расчёту зарплаты', record->>'period' USING ERRCODE = '23514';
        END IF;
        IF record->>'status' <> 'Отменено' THEN
          IF prior_income + (expected->>'taxableIncome')::numeric > 1000000000000 THEN
            RAISE EXCEPTION 'Накопленный доход превышает поддерживаемый предел' USING ERRCODE = '23514';
          END IF;
          totals := jsonb_set(totals,ARRAY[employee_id],to_jsonb(prior_income+(expected->>'taxableIncome')::numeric),true);
        END IF;
      END LOOP;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_financial_calculations() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_financial_calculations BEFORE INSERT OR UPDATE OF records,name ON public.user_collections
  FOR EACH ROW EXECUTE FUNCTION public.validate_financial_calculations();
