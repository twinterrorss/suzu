import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/auth';
import { useLedger } from '@/hooks/useLedger';
import { TAX_REGIMES, ENTITY_TYPES } from '@/lib/companyRequisites';
import {
  MONTHS_RU, REGIME_PARAMS, calculateRegimeTax, defaultPeriod, formatMoney, periodBounds, periodLabel,
  sumByDate, yearToDateBefore, type RegimePeriod,
} from '@/utils/regimeTaxes';
import { SUPPORTED_TAX_YEARS, defaultTaxYear } from '@/lib/taxYears';
import { netOfVat } from '@/utils/vat';
import { errorMessage } from '@/lib/errors';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** Parses a user-entered amount: spaces allowed, comma or dot as the decimal separator. */
const parseAmount = (value: string) => {
  const normalized = value.replace(/\s/g, '').replace(',', '.'); // \s also covers no-break spaces from formatted numbers
  return normalized === '' || !/^\d+(\.\d{1,2})?$/.test(normalized) ? NaN : Number(normalized);
};
const asInput = (value: number) => value.toFixed(2).replace(/\.00$/, '');

const RegimeTaxCard = () => {
  const { profile } = useAuth();
  const ledger = useLedger();
  const regime = profile?.tax_regime ?? null;
  const entity = profile?.entity_type ?? null;
  const [year, setYear] = useState(() => defaultTaxYear());
  const [period, setPeriod] = useState<RegimePeriod | null>(null);
  const [incomeInput, setIncomeInput] = useState<string | null>(null);
  const [expensesInput, setExpensesInput] = useState<string | null>(null);
  const [rateInput, setRateInput] = useState(String(REGIME_PARAMS.simplified.baseRate));

  const activePeriod = useMemo(() => {
    if (!regime) return null;
    const fallback = defaultPeriod(regime, new Date(), year);
    return period && period.kind === fallback.kind && period.year === year ? period : fallback;
  }, [period, regime, year]);

  const totals = useMemo(() => {
    if (!activePeriod) return null;
    try {
      const { from, to } = periodBounds(activePeriod);
      // Income excludes output VAT; deductible expenses exclude input VAT a VAT payer offsets.
      const sales = netOfVat(ledger.sales, true);
      const income = sumByDate(sales, from, to);
      const expenses = sumByDate(netOfVat(ledger.expenses, Boolean(profile?.vat_payer)), from, to);
      return { income, expenses, before: yearToDateBefore(sales, activePeriod), error: null };
    } catch (error) {
      return { income: null, expenses: null, before: 0, error: errorMessage(error) };
    }
  }, [activePeriod, ledger.sales, ledger.expenses, profile?.vat_payer]);

  if (!regime || !entity) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Налог по налоговому режиму</CardTitle>
          <CardDescription>Упрощённая декларация, КПН, ИПН для ИП, мобильное приложение, КФХ</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm">Чтобы рассчитать налог, укажите организационно-правовую форму и налоговый режим компании.</p>
          <Button asChild variant="outline"><Link to="/settings?tab=company">Заполнить реквизиты</Link></Button>
        </CardContent>
      </Card>
    );
  }

  const changePeriod = (next: RegimePeriod | null) => { setPeriod(next); setIncomeInput(null); setExpensesInput(null); };
  const changeYear = (next: number) => { setYear(next); changePeriod(null); };
  const income = incomeInput ?? (totals?.income ? asInput(totals.income.total) : '');
  const expenses = expensesInput ?? (totals?.expenses ? asInput(totals.expenses.total) : '');
  const usesExpenses = regime === 'general';

  let result: ReturnType<typeof calculateRegimeTax> | null = null;
  let calcError: string | null = totals?.error ?? null;
  if (!calcError && activePeriod) {
    const incomeValue = parseAmount(income);
    const expensesValue = usesExpenses ? parseAmount(expenses) : 0;
    const rate = Number(rateInput.replace(',', '.'));
    if (Number.isNaN(incomeValue) || Number.isNaN(expensesValue)) calcError = 'Введите сумму в тенге, не более двух знаков после запятой';
    else {
      try {
        result = calculateRegimeTax({
          regime, entityType: entity, period: activePeriod, income: incomeValue, expenses: expensesValue,
          rate: regime === 'simplified' ? rate : undefined, incomeBeforePeriod: totals?.before ?? 0,
        });
      } catch (error) { calcError = errorMessage(error); }
    }
  }

  const { minRate, maxRate } = REGIME_PARAMS.simplified;
  const source = (count: number | undefined, invalid: number | undefined, what: string) =>
    ledger.loading ? 'Загружаем данные учёта…'
      : `По данным учёта, ${what} за период: ${count ?? 0}` + (invalid ? `; записей с нераспознанной датой не учтено: ${invalid}` : '');

  return (
    <Card>
      <CardHeader>
        <CardTitle>Налог по налоговому режиму</CardTitle>
        <CardDescription>
          {ENTITY_TYPES[entity]} · {TAX_REGIMES[regime]} · <Link className="underline" to="/settings?tab=company">изменить</Link>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {ledger.error && <Alert variant="destructive"><AlertDescription>Не удалось загрузить продажи и расходы: {errorMessage(ledger.error)}. Суммы можно ввести вручную.</AlertDescription></Alert>}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="regime-year">Год</Label>
            <Select value={String(year)} onValueChange={value => changeYear(Number(value))}>
              <SelectTrigger id="regime-year"><SelectValue /></SelectTrigger>
              <SelectContent>
                {SUPPORTED_TAX_YEARS.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="regime-period">Налоговый период</Label>
            {activePeriod?.kind === 'year' ? (
              <Input id="regime-period" value={periodLabel(activePeriod)} disabled />
            ) : (
              <Select
                value={String(activePeriod && 'index' in activePeriod ? activePeriod.index : '')}
                onValueChange={value => changePeriod(activePeriod?.kind === 'half' ? { kind: 'half', year, index: Number(value) as 1 | 2 } : { kind: 'month', year, index: Number(value) })}
              >
                <SelectTrigger id="regime-period"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {activePeriod?.kind === 'half'
                    ? [1, 2].map(index => <SelectItem key={index} value={String(index)}>{periodLabel({ kind: 'half', year, index: index as 1 | 2 })}</SelectItem>)
                    : MONTHS_RU.map((name, i) => <SelectItem key={name} value={String(i + 1)}>{periodLabel({ kind: 'month', year, index: i + 1 })}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>
          {regime === 'simplified' && (
            <div className="space-y-2">
              <Label htmlFor="regime-rate">Ставка, %</Label>
              <Input id="regime-rate" inputMode="decimal" value={rateInput} onChange={e => setRateInput(e.target.value)} />
              <p className="text-xs text-muted-foreground">Базовая 4%. Маслихат может установить от {minRate}% до {maxRate}%.</p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="regime-income">{regime === 'farm' ? 'Доход от реализации сельхозпродукции, ₸' : 'Доход за период, ₸'}</Label>
            <Input id="regime-income" inputMode="decimal" value={income} onChange={e => setIncomeInput(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              {source(totals?.income?.count, totals?.income?.invalid, 'продаж')}
              {incomeInput !== null && <> · <button type="button" className="underline" onClick={() => setIncomeInput(null)}>вернуть</button></>}
            </p>
          </div>
          {usesExpenses && (
            <div className="space-y-2">
              <Label htmlFor="regime-expenses">Расходы к вычету, ₸</Label>
              <Input id="regime-expenses" inputMode="decimal" value={expenses} onChange={e => setExpensesInput(e.target.value)} />
              <p className="text-xs text-muted-foreground">
                {source(totals?.expenses?.count, totals?.expenses?.invalid, 'расходов')}. Исключите расходы, которые не относятся на вычеты.
                {expensesInput !== null && <> · <button type="button" className="underline" onClick={() => setExpensesInput(null)}>вернуть</button></>}
              </p>
            </div>
          )}
        </div>

        {calcError && <Alert variant="destructive"><AlertDescription>{calcError}</AlertDescription></Alert>}

        {result && (
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/40 p-4">
              <div className="text-sm text-muted-foreground">{result.taxName} за {activePeriod && periodLabel(activePeriod)}</div>
              <div className="text-3xl font-bold" data-testid="regime-tax-total">{formatMoney(result.tax)}</div>
              {result.form && <div className="text-sm text-muted-foreground mt-1">Форма отчётности: {result.form}</div>}
            </div>
            <table className="w-full text-sm">
              <tbody>
                {result.rows.map(([label, value]) => (
                  <tr key={label} className="border-b last:border-0">
                    <td className="py-2 pr-4 text-muted-foreground">{label}</td>
                    <td className="py-2 text-right font-medium tabular-nums">{value}</td>
                  </tr>
                ))}
                {result.deadlines.map(([label, date]) => (
                  <tr key={label} className="border-b last:border-0">
                    <td className="py-2 pr-4 text-muted-foreground">{label}</td>
                    <td className="py-2 text-right font-medium">до {date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.warnings.map(warning => (
              <Alert key={warning}><AlertTriangle className="h-4 w-4" /><AlertDescription>{warning}</AlertDescription></Alert>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Доход берётся из всех продаж за период, включая неоплаченные, без НДС; у плательщика НДС расходы тоже без НДС. В расчёт не входят зарплатные налоги, социальные
          платежи ИП за себя, НДС (см. ниже) и авансовые платежи. Ставки по Налоговому кодексу, действующему с 2026 года, МРП — по году периода; результат стоит сверить с бухгалтером.
        </p>
      </CardContent>
    </Card>
  );
};

export default RegimeTaxCard;
