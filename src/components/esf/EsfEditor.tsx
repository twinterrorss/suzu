// ESF form: buyer, contract and delivery, lines of goods and services, status in IS ESF, XML export.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Download, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { trackExport } from '@/lib/analytics';
import {
  CUSTOMER_KINDS, ESF_STATUSES, PAYMENT_FORMS, TRU_ORIGINS, esfErrors, esfFileName, esfImportXml, esfTotals, esfWarnings, isoToDots, itemAmounts, newItem, normalizeEsf,
  type CustomerKind, type Esf, type EsfCompany, type EsfErrors, type EsfItem, type EsfStatus, type PaymentForm, type TruOrigin,
} from '@/utils/esf';
import { canSend, isLocked, isUnregisteredNonresident, remoteStatusLabel } from '@/utils/esf';
import EsfSendDialog from './EsfSendDialog';
import { toast } from 'sonner';
import { contractLabel, type Contract } from '@/utils/contracts';
import { VAT_RATES, VAT_RATE_SHORT, type VatRate } from '@/utils/vat';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

interface Props {
  esf: Esf;
  isNew: boolean;
  company: EsfCompany;
  /** Contracts with buyers, for section E. */
  contracts: Contract[];
  onSave: (esf: Esf) => Promise<boolean>;
  onDelete: () => Promise<void>;
}
type ClientOption = { id: string; name: string; bin_iin: string; type: string; address: string | null; country: string };
const clientKind = (type: string): CustomerKind => type === 'ip' ? 'ip' : type === 'private' ? 'individual' : 'legal';
const money = (value: number) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value) + ' ₸';
const parse = (value: string) => value.trim() === '' ? NaN : Number(value.replace(/\s/g, '').replace(',', '.'));

function announce(e: Esf) {
  if (e.status === 'registered') toast.success(`ЭСФ № ${e.num} зарегистрирован в ИС ЭСФ, рег. № ${e.registrationNumber}`);
  else if (e.status === 'sent') toast.info(`ЭСФ № ${e.num} принят ИС ЭСФ и обрабатывается — обновите статус позже`);
  else if (e.status === 'revoked') toast.warning(`ЭСФ № ${e.num} отозван или аннулирован в ИС ЭСФ`);
  else if (e.status === 'failed') toast.error(`ЭСФ № ${e.num} не принят ИС ЭСФ: ${e.lastError}`);
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}

/** A decimal input that keeps what is typed («2,» while typing «2,5») and reports the parsed number. */
function DecimalInput({ id, value, onChange, invalid, label }: { id: string; value: number; onChange: (v: number) => void; invalid?: boolean; label?: string }) {
  const [text, setText] = useState(Number.isNaN(value) ? '' : String(value));
  useEffect(() => { setText(t => (parse(t) === value || (Number.isNaN(value) && Number.isNaN(parse(t))) ? t : String(value))); }, [value]);
  return <Input id={id} aria-label={label} inputMode="decimal" value={text} aria-invalid={invalid} className="text-right tabular-nums"
    onChange={e => { setText(e.target.value); onChange(parse(e.target.value)); }} />;
}

export default function EsfEditor({ esf, isNew, company, contracts, onSave, onDelete }: Props) {
  const [e, setE] = useState(esf);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  useEffect(() => {
    let active = true;
    if (isDemo || !user) return;
    void supabase.from('clients').select('id, name, bin_iin, type, address, country').eq('user_id', user.id).order('name')
      .then(({ data }) => { if (active) setClients(data ?? []); });
    return () => { active = false; };
  }, [isDemo, user]);

  const set = <K extends keyof Esf>(key: K, value: Esf[K]) => setE(prev => ({ ...prev, [key]: value }));
  const setItem = (index: number, patch: Partial<EsfItem>) => setE(prev => ({ ...prev, items: prev.items.map((item, i) => i === index ? { ...item, ...patch } : item) }));
  const errors: EsfErrors = useMemo(() => esfErrors(e, company), [e, company]);
  const warnings = useMemo(() => esfWarnings(e, company), [e, company]);
  const shown = submitted ? errors : {};
  const totals = esfTotals(e);
  const dirty = JSON.stringify(e) !== JSON.stringify(esf);
  const registered = esf.status === 'registered' || esf.status === 'revoked';
  const locked = isLocked(esf);
  const hasErrors = Object.keys(errors).length > 0;
  const [dialog, setDialog] = useState<'send' | 'refresh' | null>(null);
  const openSend = async () => {
    setSubmitted(true);
    if (hasErrors) return;
    if (dirty && !(await save())) return;
    setDialog('send');
  };

  const save = async (next: Esf = e) => {
    setSubmitted(true);
    if (Object.keys(esfErrors(next, company)).length || saving) return false;
    setSaving(true);
    try { return await onSave(normalizeEsf(next)); } finally { setSaving(false); }
  };
  const download = async () => {
    setSubmitted(true);
    if (hasErrors) return;
    const next = normalizeEsf(e.status === 'draft' ? { ...e, status: 'exported' } : e);
    if ((dirty || next.status !== esf.status) && !(await save(next))) return;
    setE(next);
    const blob = new Blob([esfImportXml([next], company)], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = esfFileName(next); anchor.click();
    trackExport('xml');
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const fillFromClient = (id: string) => {
    const client = clients.find(x => x.id === id);
    if (client) setE(prev => ({ ...prev, customerKind: isUnregisteredNonresident(client) ? 'nonresident' : clientKind(client.type), customerName: client.name, customerBinIin: client.bin_iin, customerAddress: client.address ?? '',
      customerCountry: isUnregisteredNonresident(client) ? client.country : 'KZ' }));
  };
  const linkContract = (id: string) => {
    const contract = contracts.find(c => c.id === id);
    setE(prev => contract
      ? { ...prev, contractId: contract.id, contractNumber: contract.number, contractDate: contract.date,
          customerName: prev.customerName || contract.counterparty, customerBinIin: prev.customerBinIin || contract.counterpartyBinIin,
          customerAddress: prev.customerAddress || contract.counterpartyAddress }
      : { ...prev, contractId: '' });
  };

  type TextKey = 'num' | 'customerName' | 'customerBinIin' | 'customerAddress' | 'customerCountry' | 'contractNumber' | 'deliveryDocNumber' | 'destination' | 'registrationNumber';
  const text = (key: TextKey, label: string, hint?: ReactNode, placeholder?: string) => (
    <Field id={'esf-' + key} label={label} error={shown[key]} hint={hint}>
      <Input id={'esf-' + key} value={e[key]} placeholder={placeholder} aria-invalid={Boolean(shown[key])} onChange={ev => set(key, ev.target.value)} />
    </Field>
  );
  const date = (key: 'date' | 'turnoverDate' | 'contractDate' | 'deliveryDocDate', label: string, hint?: ReactNode) => (
    <Field id={'esf-' + key} label={label} error={shown[key]} hint={hint}>
      <Input id={'esf-' + key} type="date" value={e[key]} aria-invalid={Boolean(shown[key])} onChange={ev => set(key, ev.target.value)} />
    </Field>
  );
  const kind = e.customerKind;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{isNew ? 'Новый ЭСФ' : `ЭСФ № ${esf.num} от ${isoToDots(esf.date)}`}</h1>
          <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            Электронный счёт-фактура · <Badge variant={esf.status === 'registered' ? 'default' : esf.status === 'revoked' ? 'destructive' : 'outline'}>{ESF_STATUSES[esf.status]}</Badge>
            {esf.registrationNumber && <span>рег. № {esf.registrationNumber}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked && <Button disabled={saving || (!dirty && !isNew)} onClick={() => void save()}>Сохранить</Button>}
          {!isNew && canSend(esf) && <Button disabled={saving} onClick={() => void openSend()} data-testid="esf-send"><Send className="h-4 w-4" />Отправить в ИС ЭСФ</Button>}
          {esf.esfId && locked && <Button variant="outline" disabled={saving} onClick={() => setDialog('refresh')} data-testid="esf-refresh"><RefreshCw className="h-4 w-4" />Обновить статус</Button>}
          <Button variant="outline" disabled={saving} onClick={() => void download()} data-testid="esf-download"><Download className="h-4 w-4" />Скачать XML для ИС ЭСФ</Button>
          {!isNew && !registered && !locked && <Button variant="ghost" disabled={saving} onClick={() => { if (window.confirm('Удалить ЭСФ?')) void onDelete(); }}>Удалить</Button>}
        </div>
      </div>
      {dirty && <p role="status" className="text-sm">Есть несохранённые изменения.</p>}
      {shown.company && <Alert variant="destructive"><AlertDescription>{shown.company} <Link className="underline" to="/settings?tab=company">Открыть реквизиты</Link></AlertDescription></Alert>}
      {submitted && hasErrors && <Alert variant="destructive" data-testid="esf-errors"><AlertDescription>Исправьте отмеченные поля — {Object.keys(errors).length}.</AlertDescription></Alert>}
      {esf.status === 'failed' && esf.lastError && <Alert variant="destructive" data-testid="esf-last-error"><AlertDescription>ИС ЭСФ не приняла ЭСФ: {esf.lastError}. Исправьте и отправьте снова.</AlertDescription></Alert>}
      {locked && <Alert><AlertDescription>ЭСФ уже в ИС ЭСФ{esf.remoteStatus ? ` (статус: ${remoteStatusLabel(esf.remoteStatus)})` : ''}, поэтому изменить его здесь нельзя. Исправления делаются исправленным или дополнительным ЭСФ на esf.gov.kz.</AlertDescription></Alert>}
      {!locked && warnings.map(w => <Alert key={w}><AlertTriangle className="h-4 w-4" /><AlertDescription>{w}</AlertDescription></Alert>)}
      <fieldset disabled={locked} className="space-y-6 min-w-0">

      <Card>
        <CardHeader><CardTitle>A. Общий раздел</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          {text('num', 'Номер в учётной системе (1.1)', 'Только цифры, сквозная нумерация')}
          {date('date', 'Дата выписки (2)')}
          {date('turnoverDate', 'Дата совершения оборота (3)', 'Дата отгрузки товара или подписания акта')}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>C. Получатель</CardTitle><CardDescription>Поставщик (раздел B) берётся из <Link className="underline" to="/settings?tab=company">реквизитов компании</Link>.</CardDescription></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field id="esf-customerKind" label="Категория получателя">
            <Select value={kind} onValueChange={v => set('customerKind', v as CustomerKind)}>
              <SelectTrigger id="esf-customerKind"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CUSTOMER_KINDS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {clients.length > 0 && kind !== 'retail' && (
            <Field id="esf-client" label="Заполнить из списка клиентов">
              <Select value="" onValueChange={fillFromClient}>
                <SelectTrigger id="esf-client"><SelectValue placeholder="Выберите клиента" /></SelectTrigger>
                <SelectContent>{clients.map(cl => <SelectItem key={cl.id} value={cl.id}>{cl.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          )}
          {kind === 'retail'
            ? <p className="md:col-span-2 text-sm text-muted-foreground">При розничной реализации получатель указывается как «Физические лица», ИИН не нужен.</p>
            : <>
                {text('customerName', kind === 'individual' ? 'ФИО получателя (17)' : 'Наименование получателя (17)')}
                {kind !== 'nonresident' && text('customerBinIin', kind === 'individual' ? 'ИИН (16), если известен' : 'ИИН/БИН (16)')}
                {kind === 'nonresident' && text('customerCountry', 'Код страны', 'Две латинские буквы: RU, CN, UZ', 'RU')}
                <div className="md:col-span-2">{text('customerAddress', 'Адрес (18)')}</div>
              </>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>E–F. Договор и поставка</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          {contracts.length > 0 && (
            <div className="md:col-span-3">
              <Field id="esf-contract" label="Договор из реестра">
                <Select value={e.contractId || 'none'} onValueChange={v => linkContract(v === 'none' ? '' : v)}>
                  <SelectTrigger id="esf-contract"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Не выбран</SelectItem>
                    {contracts.map(c => <SelectItem key={c.id} value={c.id}>{contractLabel(c)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          )}
          {text('contractNumber', 'Номер договора (27.3)', 'Пусто — «без договора»')}
          {date('contractDate', 'Дата договора (27.4)')}
          <Field id="esf-paymentForm" label="Способ расчёта (28)">
            <Select value={e.paymentForm} onValueChange={v => set('paymentForm', v as PaymentForm)}>
              <SelectTrigger id="esf-paymentForm"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(PAYMENT_FORMS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {text('deliveryDocNumber', 'Документ о поставке: номер (32.1)', 'Акт, накладная или СНТ')}
          {date('deliveryDocDate', 'Документ о поставке: дата (32.2)')}
          {text('destination', 'Пункт назначения (31)')}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>G. Товары, работы, услуги</CardTitle>
          <CardDescription>Цена — за единицу без НДС. Суммы строк считаются с точностью до тиына.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {shown.items && <p className="text-sm text-destructive" role="alert">{shown.items}</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[980px]">
              <thead><tr className="text-left text-muted-foreground">
                <th className="p-1 w-8">№</th><th className="p-1 w-56">Признак (2)</th><th className="p-1">Наименование (3)</th><th className="p-1 w-24">Ед. изм.</th>
                <th className="p-1 w-24 text-right">Кол-во</th><th className="p-1 w-32 text-right">Цена без НДС</th><th className="p-1 w-28">НДС</th>
                <th className="p-1 w-32 text-right">Сумма с НДС</th><th className="p-1 w-8" />
              </tr></thead>
              <tbody>
                {e.items.map((item, i) => {
                  const err = (k: keyof EsfItem) => shown[`item.${i}.${k}`];
                  const amounts = itemAmounts(item);
                  const rowErrors = (['origin', 'description', 'unit', 'quantity', 'unitPrice', 'vatRate'] as const).map(err).filter(Boolean);
                  return (
                    <tr key={item.id} className="border-t align-top">
                      <td className="p-1 pt-3 tabular-nums">{i + 1}</td>
                      <td className="p-1">
                        <Select value={item.origin} onValueChange={v => setItem(i, { origin: v as TruOrigin, unit: v === '6' && item.unit === 'шт' ? 'услуга' : v !== '6' && item.unit === 'услуга' ? 'шт' : item.unit })}>
                          <SelectTrigger aria-label={`Признак происхождения, строка ${i + 1}`}><SelectValue /></SelectTrigger>
                          <SelectContent>{Object.entries(TRU_ORIGINS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                        </Select>
                      </td>
                      <td className="p-1"><Input aria-label={`Наименование, строка ${i + 1}`} value={item.description} aria-invalid={Boolean(err('description'))} onChange={ev => setItem(i, { description: ev.target.value })} />
                        {rowErrors.length > 0 && <p className="mt-1 text-xs text-destructive" role="alert">{rowErrors.join('; ')}</p>}</td>
                      <td className="p-1"><Input aria-label={`Единица измерения, строка ${i + 1}`} value={item.unit} onChange={ev => setItem(i, { unit: ev.target.value })} /></td>
                      <td className="p-1"><DecimalInput id={`esf-qty-${i}`} label={`Количество, строка ${i + 1}`} value={item.quantity} invalid={Boolean(err('quantity'))} onChange={v => setItem(i, { quantity: v })} /></td>
                      <td className="p-1"><DecimalInput id={`esf-price-${i}`} label={`Цена без НДС, строка ${i + 1}`} value={item.unitPrice} invalid={Boolean(err('unitPrice'))} onChange={v => setItem(i, { unitPrice: v })} /></td>
                      <td className="p-1">
                        <Select value={item.vatRate} onValueChange={v => setItem(i, { vatRate: v as VatRate })}>
                          <SelectTrigger aria-label={`Ставка НДС, строка ${i + 1}`}><SelectValue /></SelectTrigger>
                          <SelectContent>{VAT_RATES.map(r => <SelectItem key={r} value={r} disabled={!company.vat_payer && r !== 'none'}>{VAT_RATE_SHORT[r]}</SelectItem>)}</SelectContent>
                        </Select>
                        {item.vatRate !== 'none' && Number.isFinite(amounts.vat) && <p className="mt-1 text-xs text-muted-foreground tabular-nums">{money(amounts.vat)}</p>}
                      </td>
                      <td className="p-1 pt-3 text-right tabular-nums whitespace-nowrap" data-testid={`esf-line-${i}`}>{Number.isFinite(amounts.gross) ? money(amounts.gross) : '—'}</td>
                      <td className="p-1">{e.items.length > 1 && <Button variant="ghost" size="icon" aria-label={`Удалить строку ${i + 1}`} onClick={() => setE(prev => ({ ...prev, items: prev.items.filter((_, j) => j !== i) }))}><Trash2 className="h-4 w-4" /></Button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <Button variant="outline" onClick={() => setE(prev => ({ ...prev, items: [...prev.items, newItem(company.vat_payer, { vatRate: prev.items.at(-1)?.vatRate ?? (company.vat_payer ? '16' : 'none') })] }))}><Plus className="h-4 w-4" />Добавить строку</Button>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm tabular-nums">
              <dt className="text-muted-foreground">Без НДС</dt><dd className="text-right" data-testid="esf-total-net">{money(totals.net)}</dd>
              <dt className="text-muted-foreground">НДС</dt><dd className="text-right" data-testid="esf-total-vat">{money(totals.vat)}</dd>
              <dt className="font-medium">Всего с НДС</dt><dd className="text-right font-semibold" data-testid="esf-total">{money(totals.gross)}</dd>
            </dl>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>K. Дополнительные сведения</CardTitle></CardHeader>
        <CardContent>
          <Field id="esf-addInf" label="Дополнительные сведения (43)" error={shown.addInf}>
            <Textarea id="esf-addInf" value={e.addInf} onChange={ev => set('addInf', ev.target.value)} />
          </Field>
        </CardContent>
      </Card>

      </fieldset>

      <Card>
        <CardHeader><CardTitle>Статус в ИС ЭСФ</CardTitle>
          <CardDescription>Отправьте ЭСФ кнопкой «Отправить в ИС ЭСФ» (нужен NCALayer и ключи ЭЦП) или скачайте XML и загрузите его на esf.gov.kz вручную — тогда укажите здесь регистрационный номер.</CardDescription></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {locked ? (
            <dl className="md:col-span-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <dt className="text-muted-foreground">Статус в ИС ЭСФ</dt><dd data-testid="esf-remote-status">{remoteStatusLabel(esf.remoteStatus) || ESF_STATUSES[esf.status]}</dd>
              {esf.esfId && <><dt className="text-muted-foreground">Идентификатор в ИС ЭСФ</dt><dd>{esf.esfId}</dd></>}
              {esf.registrationNumber && <><dt className="text-muted-foreground">Регистрационный номер</dt><dd data-testid="esf-registration">{esf.registrationNumber}</dd></>}
            </dl>
          ) : <>
            <Field id="esf-status" label="Статус">
              <Select value={e.status} onValueChange={v => set('status', v as EsfStatus)}>
                <SelectTrigger id="esf-status"><SelectValue /></SelectTrigger>
                <SelectContent>{[...new Set<EsfStatus>([e.status, 'draft', 'exported', 'registered', 'revoked'])].map(k => <SelectItem key={k} value={k}>{ESF_STATUSES[k]}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {text('registrationNumber', 'Регистрационный номер в ИС ЭСФ', 'Если загружали XML вручную')}
          </>}
        </CardContent>
      </Card>
      {dialog && <EsfSendDialog open mode={dialog} esfs={[esf]} company={company} onOpenChange={o => { if (!o) setDialog(null); }}
        onResults={async ([updated]) => {
          // Saving remounts the editor (and closes the dialog), so the outcome is also shown as a toast.
          const ok = await onSave(normalizeEsf(updated));
          if (ok) announce(updated);
          return ok;
        }} />}
    </div>
  );
}
