import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/auth';
import { useCollection } from '@/hooks/useCollection';
import { useLedger } from '@/hooks/useLedger';
import type { PayrollRecord } from '@/utils/payroll';
import { MONTHS } from '@/utils/payroll';
import { errorMessage } from '@/lib/errors';
import { printHtml } from '@/utils/exportData';
import { isna910, isnaBlockers, isnaFileName, isnaNotes } from '@/utils/declarations/isna';
import { IsnaButton, IsnaNotes } from './IsnaDownload';
import {
  DECLARATION_KINDS, DECLARATION_STATUSES, build910, formatTenge, halfLabel, halfYearIncome, suggestReduction,
  type Data910, type Declaration910, type DeclarationKind, type Place910,
} from '@/utils/declarations/form910';
import { declaration910Html } from '@/utils/declarations/print910';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { EntityType } from '@/lib/companyRequisites';

interface Props {
  declaration: Declaration910;
  onSave: (declaration: Declaration910) => Promise<boolean>;
  onDelete: () => Promise<void>;
}

const n = (value: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value);
const amount = (value: string) => value.trim() === '' ? NaN : Number(value.replace(/\s/g, '').replace(',', '.'));
const EMPTY_PLACE: Place910 = { ugd: '', city: '', street: '', house: '', flat: '', rate: 4, income: 0 };

const Declaration910Editor = ({ declaration, onSave, onDelete }: Props) => {
  const { profile } = useAuth();
  const ledger = useLedger();
  const [payrolls, , payrollQuery] = useCollection<PayrollRecord>('payroll');
  const loadingSources = ledger.loading || payrollQuery.isLoading;
  const sourceError = ledger.error || payrollQuery.error;
  const [draft, setDraft] = useState(declaration);
  const [busy, setBusy] = useState(false);
  const locked = draft.status === 'submitted';
  const data = draft.data;
  const setData = (patch: Partial<Data910>) => setDraft(d => ({ ...d, data: { ...d.data, ...patch } }));
  const setPlace = (index: number, patch: Partial<Place910>) => setData({ places: data.places.map((p, i) => i === index ? { ...p, ...patch } : p) });
  const company = { bin_iin: profile?.bin_iin, organization_name: profile?.organization_name, entity_type: (profile?.entity_type ?? null) as EntityType | null };
  const isIp = company.entity_type === 'ip';

  const sources = useMemo(() => {
    try {
      return {
        income: halfYearIncome(ledger.sales, draft.year, draft.period),
        reduction: suggestReduction(ledger.sales, payrolls, draft.year, draft.period),
        error: null,
      };
    } catch (error) { return { income: 0, reduction: null, error: errorMessage(error) }; }
  }, [ledger.sales, payrolls, draft.year, draft.period]);

  let result: ReturnType<typeof build910> | null = null;
  let buildError = sources.error ?? (sourceError ? `Не удалось загрузить продажи или ведомости: ${errorMessage(sourceError)}` : null);
  if (!buildError && !loadingSources) {
    try { result = build910({ declaration: draft, company, ledgerIncome: sources.income, suggestedReduction: sources.reduction?.amount ?? 0 }); }
    catch (error) { buildError = errorMessage(error); }
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(declaration);
  const isnaBlocked = result ? isnaBlockers({ form: draft.form, kind: draft.kind, errors: result.errors, inputErrors: result.inputErrors }) : [];
  const isnaBuild = result ? () => isna910(draft, company, result) : null;

  const save = async (next = draft) => {
    setBusy(true);
    try { return await onSave(next); } finally { setBusy(false); }
  };
  const title = `Форма 910.00 — ${halfLabel(draft.year, draft.period)}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">Декларация для налогоплательщиков, применяющих СНР на основе упрощённой декларации · {DECLARATION_STATUSES[draft.status]}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked && <Button disabled={busy || !dirty || !result || result.inputErrors > 0 || !Number.isFinite(data.places.reduce((s, p) => s + p.rate, 0))} onClick={() => void save()}>Сохранить</Button>}
          <Button variant="outline" disabled={!result} onClick={() => result && printHtml(title, declaration910Html(draft, result), 'A4 portrait')}>Печать / PDF</Button>
          <IsnaButton fileName={isnaFileName(draft.form, draft.year, draft.period, company.bin_iin)} build={isnaBuild} blockers={isnaBlocked} />
          {locked
            ? <Button variant="outline" disabled={busy} onClick={() => void save({ ...draft, status: 'draft' })}>Вернуть в черновик</Button>
            : <Button variant="outline" disabled={busy || dirty || !result || result.errors.length > 0} onClick={() => void save({ ...draft, status: 'submitted' })}>Отметить как сданную</Button>}
          {!locked && <Button variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Удалить декларацию?')) void onDelete(); }}>Удалить</Button>}
        </div>
      </div>
      {result && <IsnaNotes blockers={isnaBlocked} notes={isnaNotes(draft.form, draft.kind)} />}
      {dirty && <p role="status" className="text-sm">Есть несохранённые изменения.</p>}
      {loadingSources && <p role="status" className="text-sm">Загружаем продажи и ведомости…</p>}
      {buildError && <Alert variant="destructive"><AlertDescription>{buildError}</AlertDescription></Alert>}

      <Card>
        <CardHeader><CardTitle>Общая информация о налогоплательщике</CardTitle>
          <CardDescription>ИИН/БИН, наименование и форма берутся из <Link className="underline" to="/settings?tab=company">реквизитов компании</Link>.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {result && <dl className="grid gap-x-6 gap-y-1 text-sm md:grid-cols-2">{result.header.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-muted-foreground">{k}:</dt><dd className="font-medium">{v || '—'}</dd></div>)}</dl>}
          <fieldset disabled={locked} className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="d-kind">5. Вид декларации</Label>
              <Select value={draft.kind} onValueChange={v => setDraft(d => ({ ...d, kind: v as DeclarationKind }))} disabled={locked}>
                <SelectTrigger id="d-kind"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(DECLARATION_KINDS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {draft.kind === 'notice' && <>
              <div className="space-y-2"><Label htmlFor="d-notice-number">6A. Номер уведомления</Label><Input id="d-notice-number" value={data.noticeNumber} onChange={e => setData({ noticeNumber: e.target.value })} /></div>
              <div className="space-y-2"><Label htmlFor="d-notice-date">6B. Дата уведомления</Label><Input id="d-notice-date" type="date" value={data.noticeDate} onChange={e => setData({ noticeDate: e.target.value })} /></div>
            </>}
            <div className="space-y-2">
              <Label htmlFor="d-activities">10. Виды деятельности (коды ОКЭД через запятую)</Label>
              <Input id="d-activities" value={data.activities.join(', ')} onChange={e => setData({ activities: e.target.value.split(/[,\s]+/).filter(Boolean) })} />
            </div>
            {isIp && <div className="space-y-2"><Label htmlFor="d-akim">11. БИН аппарата акима (если есть)</Label><Input id="d-akim" inputMode="numeric" value={data.akimBin} onChange={e => setData({ akimBin: e.target.value.trim() })} /></div>}
            <div className="flex items-center gap-2"><Switch id="d-accounting" checked={data.keepsAccounting} disabled={locked || !isIp} onCheckedChange={v => setData({ keepsAccounting: v })} /><Label htmlFor="d-accounting">7. Ведёт бухгалтерский учёт</Label></div>
            <div className="flex items-center gap-2"><Switch id="d-resident" checked={data.resident} disabled={locked} onCheckedChange={v => setData({ resident: v })} /><Label htmlFor="d-resident">8. Резидент Республики Казахстан</Label></div>
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Места осуществления деятельности и налог (приложение 910.01)</CardTitle>
          <CardDescription>Доход первого места по умолчанию — продажи за полугодие без НДС ({formatTenge(sources.income)}). При нескольких местах распределите доход между ними.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <fieldset disabled={locked} className="space-y-4">
            {data.places.map((place, i) => (
              <div key={i} className="grid gap-3 rounded-md border p-3 md:grid-cols-8">
                <div className="space-y-1"><Label htmlFor={`p${i}-ugd`}>B. Код УГД</Label><Input id={`p${i}-ugd`} inputMode="numeric" maxLength={4} value={place.ugd} onChange={e => setPlace(i, { ugd: e.target.value.trim() })} /></div>
                <div className="space-y-1 md:col-span-2"><Label htmlFor={`p${i}-city`}>C. Город (село, посёлок)</Label><Input id={`p${i}-city`} value={place.city} onChange={e => setPlace(i, { city: e.target.value })} /></div>
                <div className="space-y-1 md:col-span-2"><Label htmlFor={`p${i}-street`}>D. Улица</Label><Input id={`p${i}-street`} value={place.street} onChange={e => setPlace(i, { street: e.target.value })} /></div>
                <div className="space-y-1"><Label htmlFor={`p${i}-house`}>E. Дом</Label><Input id={`p${i}-house`} value={place.house} onChange={e => setPlace(i, { house: e.target.value })} /></div>
                <div className="space-y-1"><Label htmlFor={`p${i}-flat`}>F. Офис</Label><Input id={`p${i}-flat`} value={place.flat} onChange={e => setPlace(i, { flat: e.target.value })} /></div>
                <div className="space-y-1"><Label htmlFor={`p${i}-rate`}>G. Ставка, %</Label><Input id={`p${i}-rate`} inputMode="decimal" value={place.rate == null || Number.isNaN(place.rate) ? '' : String(place.rate)} onChange={e => setPlace(i, { rate: amount(e.target.value) })} /></div>
                <div className="space-y-1 md:col-span-3">
                  <Label htmlFor={`p${i}-income`}>H. Доход, ₸</Label>
                  <Input id={`p${i}-income`} inputMode="decimal" placeholder={i === 0 ? String(sources.income) : '0'} value={place.income == null || Number.isNaN(place.income) ? '' : String(place.income)}
                    onChange={e => setPlace(i, { income: e.target.value.trim() === '' && i === 0 ? null : amount(e.target.value) })} />
                  {i === 0 && <p className="text-xs text-muted-foreground">{place.income === null ? 'Из продаж за полугодие' : 'Введено вручную — очистите поле, чтобы взять из учёта'}</p>}
                </div>
                {data.places.length > 1 && <div className="flex items-end"><Button type="button" variant="ghost" onClick={() => setData({ places: data.places.filter((_, j) => j !== i) })}>Удалить место</Button></div>}
              </div>
            ))}
            <Button type="button" variant="outline" onClick={() => setData({ places: [...data.places, { ...EMPTY_PLACE }] })}>Добавить место деятельности</Button>
            <div className="space-y-1 max-w-md">
              <Label htmlFor="d-reduction">910.01.001. Сумма к уменьшению (п. 1 ст. 724 НК), ₸</Label>
              <Input id="d-reduction" inputMode="decimal" placeholder={String(sources.reduction?.amount ?? 0)} value={data.reduction == null || Number.isNaN(data.reduction) ? '' : String(data.reduction)}
                onChange={e => setData({ reduction: e.target.value.trim() === '' ? null : amount(e.target.value) })} />
              <p className="text-xs text-muted-foreground">
                {sources.reduction?.fromMonth === null || !sources.reduction
                  ? `Доход с начала года не превысил 24 000 МРП (${formatTenge(sources.reduction?.threshold ?? 0)}) — уменьшения нет.`
                  : `Доход превысил 24 000 МРП в месяце «${MONTHS[sources.reduction.fromMonth]}»; по ведомостям с этого месяца — ${formatTenge(sources.reduction.amount)}.`}
                {data.reduction !== null && ' Введено вручную — очистите поле, чтобы взять расчёт.'}
              </p>
            </div>
          </fieldset>
          {result && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-muted-foreground"><th className="p-2">A</th><th className="p-2 text-right">G Ставка</th><th className="p-2 text-right">H Доход</th><th className="p-2 text-right">I Вес, %</th><th className="p-2 text-right">J Уменьшение</th><th className="p-2 text-right">K Доход для налога</th><th className="p-2 text-right">L Налог</th></tr></thead>
                <tbody>{result.appendix.map(r => (
                  <tr key={r.n} className="border-t"><td className="p-2">{r.n}</td><td className="p-2 text-right">{n(r.place.rate)}%</td><td className="p-2 text-right tabular-nums">{n(r.income)}</td><td className="p-2 text-right">{r.share.toFixed(1)}</td><td className="p-2 text-right tabular-nums">{n(r.reduction)}</td><td className="p-2 text-right tabular-nums">{n(r.base)}</td><td className="p-2 text-right tabular-nums">{n(r.tax)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {result && (
        <Card>
          <CardHeader><CardTitle>Исчисленные налоги</CardTitle><CardDescription>Суммы в тенге, без тиынов.</CardDescription></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <tbody>{result.lines.map(line => (
                <tr key={line.code} className="border-b last:border-0">
                  <td className="py-2 pr-3 font-mono text-xs whitespace-nowrap align-top">{line.code}</td>
                  <td className="py-2 pr-3">{line.label}</td>
                  <td className="py-2 text-right font-medium tabular-nums whitespace-nowrap" data-testid={'line-' + line.code}>{n(line.value)}</td>
                </tr>
              ))}</tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {isIp && result?.social && (
        <Card>
          <CardHeader><CardTitle>Социальные платежи за индивидуального предпринимателя</CardTitle>
            <CardDescription>Укажите доход, который предприниматель заявляет за себя по каждому месяцу (не меньше 1 МЗП).</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <fieldset disabled={locked} className="grid gap-3 md:grid-cols-6">
              {data.ipIncome.map((value, m) => (
                <div key={m} className="space-y-1">
                  <Label htmlFor={`ip-income-${m}`}>{MONTHS[(draft.period - 1) * 6 + m]}</Label>
                  <Input id={`ip-income-${m}`} inputMode="decimal" value={value == null || Number.isNaN(value) ? '' : String(value)} onChange={e => setData({ ipIncome: data.ipIncome.map((v, j) => j === m ? amount(e.target.value) : v) })} />
                </div>
              ))}
            </fieldset>
            <div className="flex items-center gap-2"><Switch id="d-opvr" checked={data.ipEmployerPension} disabled={locked} onCheckedChange={v => setData({ ipEmployerPension: v })} /><Label htmlFor="d-opvr">Платит ОПВР за себя (не платят родившиеся до 1975 года)</Label></div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-muted-foreground"><th className="p-2 text-left">Строка</th>{['I', 'II', 'III', 'IV', 'V', 'VI'].map(m => <th key={m} className="p-2 text-right">{m}</th>)}<th className="p-2 text-right">VII Итого</th></tr></thead>
                <tbody>{result.social.map(row => (
                  <tr key={row.code} className="border-t" title={row.label}>
                    <td className="p-2"><div className="font-mono text-xs">{row.code}</div><div className="text-xs text-muted-foreground">{row.label}</div></td>
                    {row.months.map((v, i) => <td key={i} className="p-2 text-right tabular-nums">{n(v)}</td>)}
                    <td className="p-2 text-right font-medium tabular-nums" data-testid={'line-' + row.code}>{n(row.total)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Ответственность налогоплательщика</CardTitle></CardHeader>
        <CardContent>
          <fieldset disabled={locked} className="grid gap-4 md:grid-cols-4">
            <div className="space-y-1 md:col-span-2"><Label htmlFor="d-director">ФИО руководителя</Label><Input id="d-director" value={data.director} onChange={e => setData({ director: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="d-submit">Дата подачи</Label><Input id="d-submit" type="date" value={data.submitDate} onChange={e => setData({ submitDate: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="d-ogd">Код ОГД по месту нахождения</Label><Input id="d-ogd" inputMode="numeric" maxLength={4} value={data.ogdLocation} onChange={e => setData({ ogdLocation: e.target.value.trim() })} /></div>
            {isIp && <div className="space-y-1"><Label htmlFor="d-ogd-res">Код ОГД по месту жительства</Label><Input id="d-ogd-res" inputMode="numeric" maxLength={4} value={data.ogdResidence} onChange={e => setData({ ogdResidence: e.target.value.trim() })} /></div>}
          </fieldset>
        </CardContent>
      </Card>

      {result && (
        <div className="space-y-3">
          {result.deadlines.map(([label, date]) => <p key={label} className="text-sm"><span className="text-muted-foreground">{label}:</span> до {date}</p>)}
          {result.errors.length > 0 && (
            <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertDescription>
              <p className="font-medium">Перед подачей исправьте:</p>
              <ul className="list-disc pl-5" data-testid="declaration-errors">{result.errors.map(x => <li key={x}>{x}</li>)}</ul>
            </AlertDescription></Alert>
          )}
          {result.warnings.map(w => <Alert key={w}><AlertTriangle className="h-4 w-4" /><AlertDescription>{w}</AlertDescription></Alert>)}
          <p className="text-xs text-muted-foreground">Черновик по бланку 2026 года (приказ МФ РК № 695, приложение 27). Перенесите значения в кабинет налогоплательщика ИСНА или загрузите файл кнопкой «Скачать для ИСНА» и сверьте с бухгалтером.</p>
        </div>
      )}
    </div>
  );
};

export default Declaration910Editor;
