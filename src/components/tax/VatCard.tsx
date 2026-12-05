import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/auth';
import { useLedger } from '@/hooks/useLedger';
import { NO_VAT_REGIMES } from '@/lib/companyRequisites';
import { SUPPORTED_TAX_YEARS, defaultTaxYear } from '@/lib/taxYears';
import { errorMessage } from '@/lib/errors';
import {
  calculateVatReturn, defaultQuarter, formatMoney, quarterBounds, quarterLabel, summarizeVat, yearTurnover, type VatQuarter,
} from '@/utils/vat';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** Parses a user-entered amount: spaces allowed, comma or dot as the decimal separator. */
const parseAmount = (value: string) => {
  const normalized = value.replace(/\s/g, '').replace(',', '.');
  return normalized === '' || !/^\d+(\.\d{1,2})?$/.test(normalized) ? NaN : Number(normalized);
};
const asInput = (value: number) => value.toFixed(2).replace(/\.00$/, '');

const VatCard = () => {
  const { profile } = useAuth();
  const ledger = useLedger();
  const [period, setPeriod] = useState<VatQuarter>(() => defaultQuarter());
  const [inputVatInput, setInputVatInput] = useState<string | null>(null);
  const regime = profile?.tax_regime ?? null;
  const vatPayer = Boolean(profile?.vat_payer);
  const thresholdYear = defaultTaxYear();

  const data = useMemo(() => {
    try {
      if (vatPayer) {
        const { from, to } = quarterBounds(period);
        return { sales: summarizeVat(ledger.sales, from, to), expenses: summarizeVat(ledger.expenses, from, to), threshold: null, error: null };
      }
      return { sales: null, expenses: null, threshold: yearTurnover(ledger.sales, thresholdYear), error: null };
    } catch (error) {
      return { sales: null, expenses: null, threshold: null, error: errorMessage(error) };
    }
  }, [vatPayer, period, ledger.sales, ledger.expenses, thresholdYear]);

  const header = (
    <CardHeader>
      <CardTitle>НДС</CardTitle>
      <CardDescription>Ставка 16%, налоговый период — квартал, декларация 300.00</CardDescription>
    </CardHeader>
  );

  if (regime && NO_VAT_REGIMES.includes(regime)) {
    return <Card>{header}<CardContent><p className="text-sm">На этом специальном налоговом режиме НДС не применяется: плательщиков снимают с учёта по НДС.</p></CardContent></Card>;
  }

  if (!vatPayer) {
    const t = data.threshold;
    const share = t ? Math.min(100, (t.turnover / t.threshold) * 100) : 0;
    return (
      <Card>
        {header}
        <CardContent className="space-y-3">
          <p className="text-sm">Компания не стоит на учёте по НДС. Следите за оборотом: постановка обязательна, если он за календарный год превысил 10 000 МРП.</p>
          {data.error && <Alert variant="destructive"><AlertDescription>{data.error}</AlertDescription></Alert>}
          {t && (
            <div className="space-y-2">
              <div className="flex flex-wrap justify-between gap-2 text-sm">
                <span>Оборот за {thresholdYear} год по продажам</span>
                <span className="font-medium tabular-nums" data-testid="vat-turnover">{formatMoney(t.turnover)} из {formatMoney(t.threshold)}</span>
              </div>
              <div className="h-2 rounded bg-muted" role="progressbar" aria-label="Доля порога НДС" aria-valuenow={Math.round(share)} aria-valuemin={0} aria-valuemax={100}>
                <div className={`h-2 rounded ${t.exceeded ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${share}%` }} />
              </div>
              {t.exceeded && (
                <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertDescription>
                  Оборот превысил порог. Подайте заявление о постановке на учёт по НДС не позднее 5 рабочих дней со дня превышения, затем отметьте это в <Link className="underline" to="/settings?tab=company">реквизитах компании</Link>.
                </AlertDescription></Alert>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  // Input VAT on purchases and VAT paid on import, both taken to offset.
  const inputVatDefault = data.expenses ? asInput(Math.round((data.expenses.vat + data.expenses.importVat) * 100) / 100) : '';
  const inputVatText = inputVatInput ?? inputVatDefault;
  let result: ReturnType<typeof calculateVatReturn> | null = null;
  let calcError = data.error;
  if (!calcError && data.sales) {
    const inputVat = parseAmount(inputVatText);
    if (Number.isNaN(inputVat)) calcError = 'Введите сумму в тенге, не более двух знаков после запятой';
    else {
      try { result = calculateVatReturn({ period, sales: data.sales, inputVat }); } catch (error) { calcError = errorMessage(error); }
    }
  }
  const changePeriod = (next: VatQuarter) => { setPeriod(next); setInputVatInput(null); };

  return (
    <Card>
      {header}
      <CardContent className="space-y-5">
        {ledger.error && <Alert variant="destructive"><AlertDescription>Не удалось загрузить продажи и расходы: {errorMessage(ledger.error)}.</AlertDescription></Alert>}
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="vat-year">Год</Label>
            <Select value={String(period.year)} onValueChange={value => changePeriod({ ...period, year: Number(value) })}>
              <SelectTrigger id="vat-year"><SelectValue /></SelectTrigger>
              <SelectContent>{SUPPORTED_TAX_YEARS.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="vat-quarter">Квартал</Label>
            <Select value={String(period.quarter)} onValueChange={value => changePeriod({ ...period, quarter: Number(value) as VatQuarter['quarter'] })}>
              <SelectTrigger id="vat-quarter"><SelectValue /></SelectTrigger>
              <SelectContent>{([1, 2, 3, 4] as const).map(q => <SelectItem key={q} value={String(q)}>{quarterLabel({ year: period.year, quarter: q })}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="vat-input">НДС в зачёт, ₸</Label>
            <Input id="vat-input" inputMode="decimal" value={inputVatText} onChange={e => setInputVatInput(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              {ledger.loading ? 'Загружаем данные учёта…' : `По расходам с НДС за квартал: ${data.expenses ? Object.values(data.expenses.byRate).reduce((n, r) => n + (r.vat ? r.count : 0), 0) : 0}${data.expenses?.importVat ? `, НДС на импорт ${data.expenses.importVat.toLocaleString('ru-RU')} ₸` : ''}`}
              {inputVatInput !== null && <> · <button type="button" className="underline" onClick={() => setInputVatInput(null)}>вернуть</button></>}
            </p>
          </div>
        </div>

        {calcError && <Alert variant="destructive"><AlertDescription>{calcError}</AlertDescription></Alert>}

        {result && (
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/40 p-4">
              <div className="text-sm text-muted-foreground">{result.excess ? 'Превышение НДС в зачёт' : 'НДС к уплате'} за {quarterLabel(period)}</div>
              <div className="text-3xl font-bold" data-testid="vat-total">{formatMoney(result.excess || result.payable)}</div>
              <div className="text-sm text-muted-foreground mt-1">Форма отчётности: 300.00</div>
            </div>
            <table className="w-full text-sm">
              <tbody>
                {[...result.rows, ...result.deadlines.map(([label, date]) => [label, 'до ' + date] as [string, string])].map(([label, value]) => (
                  <tr key={label} className="border-b last:border-0">
                    <td className="py-2 pr-4 text-muted-foreground">{label}</td>
                    <td className="py-2 text-right font-medium tabular-nums">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.warnings.map(warning => <Alert key={warning}><AlertTriangle className="h-4 w-4" /><AlertDescription>{warning}</AlertDescription></Alert>)}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          НДС начисляется по всем продажам квартала, включая неоплаченные. В зачёт берётся НДС, указанный в расходах; оставьте только суммы по ЭСФ
          от поставщиков — плательщиков НДС по расходам для облагаемого оборота, оплаченным наличными не более 1 000 МРП. Сроки с учётом выходных,
          без праздничных дней. Результат стоит сверить с бухгалтером.
        </p>
      </CardContent>
    </Card>
  );
};

export default VatCard;
