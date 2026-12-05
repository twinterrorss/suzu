// Editor for declarations 300.00, 200.00 and 100.00: shared title/responsibility fields,
// form-specific inputs, and the computed lines rendered section by section.
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/auth';
import { useCollection } from '@/hooks/useCollection';
import { useLedger } from '@/hooks/useLedger';
import { errorMessage } from '@/lib/errors';
import type { EntityType, TaxRegime } from '@/lib/companyRequisites';
import { MONTHS, type PayrollRecord } from '@/utils/payroll';
import { printHtml } from '@/utils/exportData';
import {
  DECLARATION_KINDS, DECLARATION_STATUSES, FORMS, formatCell, periodLabel,
  type CommonData, type Company, type Declaration, type DeclarationKind, type FormResult,
} from '@/utils/declarations/common';
import { build300, ledgerInputVat, type Data300, type Declaration300 } from '@/utils/declarations/form300';
import { build200, type Data200, type Declaration200 } from '@/utils/declarations/form200';
import { build100, ledger100, type Data100, type Declaration100 } from '@/utils/declarations/form100';
import { formResultHtml } from '@/utils/declarations/printForm';
import { isna200, isna300, isnaBlockers, isnaFileName, isnaNotes } from '@/utils/declarations/isna';
import { IsnaButton, IsnaNotes } from './IsnaDownload';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

type AnyDeclaration = Declaration300 | Declaration200 | Declaration100;
interface Props { declaration: AnyDeclaration; onSave: (d: Declaration) => Promise<boolean>; onDelete: () => Promise<void> }

const parse = (value: string) => value.trim() === '' ? NaN : Number(value.replace(/\s/g, '').replace(',', '.'));
const shown = (value: number | null | undefined) => value == null || Number.isNaN(value) ? '' : String(value);
const money = (value: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value) + ' ₸';

/** An amount input; with `auto` an empty field means «take from the ledger» (null). */
function Amount({ id, label, value, onChange, auto, hint }: { id: string; label: string; value: number | null; onChange: (v: number | null) => void; auto?: number; hint?: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} inputMode="decimal" placeholder={auto === undefined ? '0' : String(auto)} value={shown(value)}
        onChange={e => onChange(auto !== undefined && e.target.value.trim() === '' ? null : parse(e.target.value))} />
      {auto !== undefined && <p className="text-xs text-muted-foreground">{value === null ? `Из учёта: ${money(auto)}` : 'Введено вручную — очистите поле, чтобы взять из учёта'}</p>}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ResultView({ result }: { result: FormResult }) {
  return (
    <>
      <Card>
        <CardHeader><CardTitle>Общая информация о налогоплательщике</CardTitle>
          <CardDescription>ИИН/БИН и наименование берутся из <Link className="underline" to="/settings?tab=company">реквизитов компании</Link>.</CardDescription></CardHeader>
        <CardContent><dl className="grid gap-x-6 gap-y-1 text-sm md:grid-cols-2">{result.header.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-muted-foreground">{k}:</dt><dd className="font-medium">{v || '—'}</dd></div>)}</dl></CardContent>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        {result.summary.map(([label, value]) => (
          <div key={label} className="rounded-lg border bg-muted/40 p-4"><div className="text-sm text-muted-foreground">{label}</div><div className="text-3xl font-bold" data-testid="declaration-summary">{money(value)}</div></div>
        ))}
      </div>
      {result.sections.map(section => (
        <Card key={section.title}>
          <CardHeader><CardTitle className="text-base">{section.title}</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-muted-foreground"><th className="p-2 text-left">Код</th><th className="p-2 text-left">Наименование</th>{section.columns.map(c => <th key={c} className="p-2 text-right whitespace-nowrap">{c}</th>)}</tr></thead>
              <tbody>{section.rows.map(row => (
                <tr key={row.code} className="border-t">
                  <td className="p-2 font-mono text-xs whitespace-nowrap align-top">{row.code}</td>
                  <td className="p-2">{row.label}</td>
                  {row.cells.map((cell, i) => <td key={i} className="p-2 text-right tabular-nums whitespace-nowrap" data-testid={`line-${row.code}-${i}`}>{formatCell(cell)}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </CardContent>
        </Card>
      ))}
      <div className="space-y-3">
        {result.deadlines.map(([label, date]) => <p key={label} className="text-sm"><span className="text-muted-foreground">{label}:</span> {/^\d{2}\.\d{2}\.\d{4}$/.test(date) ? `до ${date}` : date}</p>)}
        {result.errors.length > 0 && (
          <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertDescription>
            <p className="font-medium">Перед подачей исправьте:</p>
            <ul className="list-disc pl-5" data-testid="declaration-errors">{result.errors.map(x => <li key={x}>{x}</li>)}</ul>
          </AlertDescription></Alert>
        )}
        {result.warnings.map(w => <Alert key={w}><AlertTriangle className="h-4 w-4" /><AlertDescription>{w}</AlertDescription></Alert>)}
        <p className="text-xs text-muted-foreground">Черновик по бланку 2026 года (приказ МФ РК № 695). Перенесите значения в кабинет налогоплательщика ИСНА или загрузите файл кнопкой «Скачать для ИСНА» (200.00, 300.00) и сверьте с бухгалтером.</p>
      </div>
    </>
  );
}

const DeclarationEditor = ({ declaration, onSave, onDelete }: Props) => {
  const { profile } = useAuth();
  const ledger = useLedger();
  const [payrolls, , payrollQuery] = useCollection<PayrollRecord>('payroll');
  const [draft, setDraft] = useState<AnyDeclaration>(declaration);
  const [busy, setBusy] = useState(false);
  const locked = draft.status === 'submitted';
  const company: Company = {
    bin_iin: profile?.bin_iin, organization_name: profile?.organization_name, entity_type: (profile?.entity_type ?? null) as EntityType | null,
    tax_regime: (profile?.tax_regime ?? null) as TaxRegime | null, vat_payer: profile?.vat_payer, director_name: profile?.director_name,
  };
  const loading = ledger.loading || payrollQuery.isLoading;
  const sourceError = ledger.error || payrollQuery.error;
  const setCommon = (patch: Partial<CommonData>) => setDraft(d => ({ ...d, data: { ...d.data, ...patch } }) as AnyDeclaration);
  const set300 = (patch: Partial<Data300>) => setDraft(d => ({ ...d, data: { ...(d as Declaration300).data, ...patch } }) as AnyDeclaration);
  const set200 = (patch: Partial<Data200>) => setDraft(d => ({ ...d, data: { ...(d as Declaration200).data, ...patch } }) as AnyDeclaration);
  const set100 = (patch: Partial<Data100>) => setDraft(d => ({ ...d, data: { ...(d as Declaration100).data, ...patch } }) as AnyDeclaration);

  const ledger100Values = useMemo(() => {
    if (draft.form !== '100.00') return null;
    try { return ledger100({ year: draft.year, vatPayer: Boolean(profile?.vat_payer), sales: ledger.sales, expenses: ledger.expenses, payrolls }); }
    catch { return null; }
  }, [draft.form, draft.year, profile?.vat_payer, ledger.sales, ledger.expenses, payrolls]);

  const inputVatFromLedger = useMemo(() => {
    if (draft.form !== '300.00') return null;
    try { return ledgerInputVat(ledger.expenses, draft.year, draft.period); } catch { return null; }
  }, [draft.form, draft.year, draft.period, ledger.expenses]);

  let result: FormResult | null = null;
  let buildError = sourceError ? `Не удалось загрузить данные учёта: ${errorMessage(sourceError)}` : null;
  if (!buildError && !loading) {
    try {
      if (draft.form === '300.00') result = build300({ declaration: draft, company, sales: ledger.sales, expenses: ledger.expenses });
      else if (draft.form === '200.00') result = build200({ declaration: draft, company, payrolls });
      else if (ledger100Values) result = build100({ declaration: draft, company, ledger: ledger100Values });
    } catch (error) { buildError = errorMessage(error); }
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(declaration);
  const isnaBlocked = result ? isnaBlockers({ form: draft.form, kind: draft.kind, errors: result.errors, inputErrors: result.inputErrors }) : [];
  const isnaBuild = !result ? null
    : draft.form === '200.00' ? () => isna200(draft, company, result)
    : draft.form === '300.00' ? () => isna300(draft, company, result)
    : null;
  const save = async (next: AnyDeclaration = draft) => { setBusy(true); try { return await onSave(next); } finally { setBusy(false); } };
  const title = `Форма ${draft.form} — ${periodLabel(draft.form, draft.year, draft.period)}`;
  const data = draft.data;
  const isGeneralIp = company.entity_type === 'ip' && company.tax_regime === 'general';
  const ledgerMoney = (v: bigint | undefined) => v === undefined ? undefined : Number(v) / 100;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{FORMS[draft.form].name} · {DECLARATION_STATUSES[draft.status]}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked && <Button disabled={busy || !dirty || !result || result.inputErrors > 0} onClick={() => void save()}>Сохранить</Button>}
          <Button variant="outline" disabled={!result} onClick={() => result && printHtml(title, formResultHtml(result, data), 'A4 portrait')}>Печать / PDF</Button>
          <IsnaButton fileName={isnaFileName(draft.form, draft.year, draft.period, company.bin_iin)} build={isnaBuild} blockers={isnaBlocked} />
          {locked
            ? <Button variant="outline" disabled={busy} onClick={() => void save({ ...draft, status: 'draft' })}>Вернуть в черновик</Button>
            : <Button variant="outline" disabled={busy || dirty || !result || result.errors.length > 0} onClick={() => void save({ ...draft, status: 'submitted' })}>Отметить как сданную</Button>}
          {!locked && <Button variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Удалить декларацию?')) void onDelete(); }}>Удалить</Button>}
        </div>
      </div>
      {result && <IsnaNotes blockers={isnaBlocked} notes={isnaNotes(draft.form, draft.kind)} />}
      {dirty && <p role="status" className="text-sm">Есть несохранённые изменения.</p>}
      {loading && <p role="status" className="text-sm">Загружаем данные учёта…</p>}
      {buildError && <Alert variant="destructive"><AlertDescription>{buildError}</AlertDescription></Alert>}

      <Card>
        <CardHeader><CardTitle>Данные для заполнения</CardTitle></CardHeader>
        <CardContent>
          <fieldset disabled={locked} className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="d-kind">Вид декларации</Label>
              <Select value={draft.kind} disabled={locked} onValueChange={v => setDraft(d => ({ ...d, kind: v as DeclarationKind }))}>
                <SelectTrigger id="d-kind"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(DECLARATION_KINDS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {draft.kind === 'notice' && <>
              <div className="space-y-1"><Label htmlFor="d-notice-number">Номер уведомления</Label><Input id="d-notice-number" value={data.noticeNumber} onChange={e => setCommon({ noticeNumber: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="d-notice-date">Дата уведомления</Label><Input id="d-notice-date" type="date" value={data.noticeDate} onChange={e => setCommon({ noticeDate: e.target.value })} /></div>
            </>}
            <div className="space-y-1"><Label htmlFor="d-director">ФИО руководителя</Label><Input id="d-director" value={data.director} onChange={e => setCommon({ director: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="d-ogd">Код ОГД по месту нахождения</Label><Input id="d-ogd" inputMode="numeric" maxLength={4} value={data.ogdLocation} onChange={e => setCommon({ ogdLocation: e.target.value.trim() })} /></div>
            {company.entity_type === 'ip' && <div className="space-y-1"><Label htmlFor="d-ogd-res">Код ОГД по месту жительства</Label><Input id="d-ogd-res" inputMode="numeric" maxLength={4} value={data.ogdResidence ?? ''} onChange={e => setCommon({ ogdResidence: e.target.value.trim() })} /></div>}
            <div className="space-y-1"><Label htmlFor="d-submit">Дата подачи</Label><Input id="d-submit" type="date" value={data.submitDate} onChange={e => setCommon({ submitDate: e.target.value })} /></div>
            <div className="flex items-center gap-2"><Switch id="d-resident" checked={data.resident} disabled={locked} onCheckedChange={v => setCommon({ resident: v })} /><Label htmlFor="d-resident">Резидент Республики Казахстан</Label></div>

            {draft.form === '300.00' && <>
              <div className="space-y-1">
                <Label htmlFor="d-method">Метод отнесения в зачёт НДС</Label>
                <Select value={draft.data.method} disabled={locked} onValueChange={v => set300({ method: v as Data300['method'] })}>
                  <SelectTrigger id="d-method"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="proportional">пропорциональный</SelectItem><SelectItem value="separate">через ведение раздельного учёта</SelectItem></SelectContent>
                </Select>
              </div>
              <Amount id="d-input-vat" label="НДС в зачёт по счетам-фактурам (300.00.013 I B), ₸" value={draft.data.inputVat} onChange={v => set300({ inputVat: v })}
                auto={inputVatFromLedger ?? 0}
                hint="Оставьте только НДС по ЭСФ от поставщиков — плательщиков НДС." />
              <div className="space-y-1"><Label htmlFor="d-vat-series">Свидетельство по НДС: серия</Label><Input id="d-vat-series" inputMode="numeric" maxLength={5} placeholder="5 цифр" value={draft.data.vatCertSeries ?? ''} onChange={e => set300({ vatCertSeries: e.target.value.trim() })} /></div>
              <div className="space-y-1"><Label htmlFor="d-vat-number">Свидетельство по НДС: номер</Label><Input id="d-vat-number" inputMode="numeric" maxLength={7} placeholder="7 цифр" value={draft.data.vatCertNumber ?? ''} onChange={e => set300({ vatCertNumber: e.target.value.trim() })} /></div>
              <Amount id="d-prior-excess" label="Превышение НДС в зачёт с прошлых периодов, ₸" value={draft.data.priorExcess} onChange={v => set300({ priorExcess: v ?? 0 })} />
            </>}

            {draft.form === '200.00' && <>
              {draft.data.foreignEmployees.map((v, i) => (
                <div key={i} className="space-y-1">
                  <Label htmlFor={`d-foreign-${i}`}>Иностранцы, {MONTHS[(draft.period - 1) * 3 + i].toLowerCase()}</Label>
                  <Input id={`d-foreign-${i}`} inputMode="numeric" value={shown(v)} onChange={e => set200({ foreignEmployees: draft.data.foreignEmployees.map((x, j) => j === i ? parse(e.target.value) : x) })} />
                </div>
              ))}
              {isGeneralIp && <>
                {draft.data.ipIncome.map((v, i) => (
                  <Amount key={i} id={`d-ip-income-${i}`} label={`Заявленный доход ИП, ${MONTHS[(draft.period - 1) * 3 + i].toLowerCase()}`} value={v}
                    onChange={x => set200({ ipIncome: draft.data.ipIncome.map((y, j) => j === i ? (x ?? NaN) : y) })} />
                ))}
                <div className="flex items-center gap-2"><Switch id="d-opvr" checked={draft.data.ipEmployerPension} disabled={locked} onCheckedChange={v => set200({ ipEmployerPension: v })} /><Label htmlFor="d-opvr">ИП платит ОПВР за себя</Label></div>
              </>}
            </>}

            {draft.form === '100.00' && <>
              <Amount id="d-sales" label="Доход от реализации (100.01.001 I), ₸" value={draft.data.salesIncome} onChange={v => set100({ salesIncome: v })} auto={ledgerMoney(ledger100Values?.salesIncome)} />
              <Amount id="d-other-income" label="Прочие доходы (100.01.019), ₸" value={draft.data.otherIncome} onChange={v => set100({ otherIncome: v ?? 0 })} />
              <Amount id="d-inv-start" label="Запасы на начало года (100.01.022 I), ₸" value={draft.data.inventoryStart} onChange={v => set100({ inventoryStart: v ?? 0 })} />
              <Amount id="d-inv-end" label="Запасы на конец года (100.01.022 II), ₸" value={draft.data.inventoryEnd} onChange={v => set100({ inventoryEnd: v ?? 0 })} />
              <Amount id="d-purchases" label="Приобретённые запасы, работы, услуги (100.01.022 III), ₸" value={draft.data.purchases} onChange={v => set100({ purchases: v })} auto={ledgerMoney(ledger100Values?.purchases)} />
              <Amount id="d-payroll" label="Зарплата и взносы работодателя (100.01.035), ₸" value={draft.data.payrollExpenses} onChange={v => set100({ payrollExpenses: v })} auto={ledgerMoney(ledger100Values?.payrollExpenses)} />
              <Amount id="d-taxes" label="Налоги и платежи в бюджет (100.01.037), ₸" value={draft.data.taxes} onChange={v => set100({ taxes: v })} auto={ledgerMoney(ledger100Values?.taxes)} />
              <Amount id="d-depreciation" label="Вычет по фиксированным активам (100.01.039), ₸" value={draft.data.depreciation} onChange={v => set100({ depreciation: v ?? 0 })} />
              <Amount id="d-other-deductions" label="Другие вычеты (100.01.042), ₸" value={draft.data.otherDeductions} onChange={v => set100({ otherDeductions: v ?? 0 })} />
              <Amount id="d-losses" label="Убытки прошлых периодов (100.01.052), ₸" value={draft.data.carriedLosses} onChange={v => set100({ carriedLosses: v ?? 0 })} />
              <Amount id="d-withheld" label="КПН, удержанный у источника (100.01.057 III), ₸" value={draft.data.withheld} onChange={v => set100({ withheld: v ?? 0 })} />
              <Amount id="d-reduction" label="Уменьшение КПН (100.01.058), ₸" value={draft.data.reduction} onChange={v => set100({ reduction: v ?? 0 })} />
            </>}
          </fieldset>
        </CardContent>
      </Card>

      {result && <ResultView result={result} />}
    </div>
  );
};

export default DeclarationEditor;
