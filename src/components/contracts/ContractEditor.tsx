// Contract form: parties, subject, price and terms; execution by linked sales or expenses; printing.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Printer } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { printHtml } from '@/utils/exportData';
import {
  CONTRACT_DIRECTIONS, CONTRACT_LANGUAGES, CONTRACT_STATUSES, CONTRACT_TYPES, COUNTERPARTY_KINDS, contractAlerts, contractErrors, contractExecution, contractParties,
  defaultCounterpartyBasis, isoToDots, normalizeContract,
  type Contract, type ContractErrors, type ContractLanguage, type ContractRequisites, type CounterpartyKind, type LinkedRecord, type PartyText,
} from '@/utils/contracts';
import { contractHtml, contractRoles } from '@/utils/contractDocument';
import VatRateSelect from '@/components/tax/VatRateSelect';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

export interface LinkedOperation extends LinkedRecord { label: string }
interface Props {
  contract: Contract;
  isNew: boolean;
  company: ContractRequisites;
  /** Sales for a contract with a buyer, expenses for one with a supplier. */
  operations: { sale: LinkedOperation[]; purchase: LinkedOperation[] };
  onSave: (contract: Contract) => Promise<boolean>;
  onDelete: () => Promise<void>;
}

type TextKey = 'number' | 'city' | 'counterparty' | 'counterpartyBinIin' | 'counterpartyAddress' | 'counterpartyBasis' | 'counterpartyBank'
  | 'counterpartyBik' | 'counterpartyIban' | 'companyBasis' | 'counterpartyNameKk'
  | `${'company' | 'counterparty'}${'SignerPosition' | 'Signer' | 'Representative' | 'PositionKk' | 'BasisKk'}`;
type ClientOption = { id: string; name: string; bin_iin: string; type: string; address: string | null };
const clientKind = (type: string): CounterpartyKind => type === 'ip' ? 'ip' : type === 'private' ? 'individual' : 'legal';

const parse = (value: string) => value.trim() === '' ? NaN : Number(value.replace(/\s/g, '').replace(',', '.'));
const shown = (value: number) => Number.isNaN(value) ? '' : String(value);
const money = (value: number) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value) + ' ₸';

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive" role="alert" id={id + '-error'}>{error}</p>}
    </div>
  );
}

export default function ContractEditor({ contract, isNew, company, operations, onSave, onDelete }: Props) {
  const [c, setC] = useState(contract);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [manualOpen, setManualOpen] = useState({ company: false, counterparty: false });
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  useEffect(() => {
    let active = true;
    if (isDemo || !user) return;
    void supabase.from('clients').select('id, name, bin_iin, type, address').eq('user_id', user.id).order('name')
      .then(({ data }) => { if (active) setClients(data ?? []); });
    return () => { active = false; };
  }, [isDemo, user]);

  const set = <K extends keyof Contract>(key: K, value: Contract[K]) => setC(prev => ({ ...prev, [key]: value }));
  const errors: ContractErrors = useMemo(() => contractErrors(c, company), [c, company]);
  const shownErrors = submitted ? errors : {};
  const execution = useMemo(() => contractExecution(contract, operations[contract.direction]), [contract, operations]);
  const alerts = isNew ? [] : contractAlerts(contract, execution);
  const [providerRole, customerRole] = contractRoles(c.type);
  const ourRole = c.direction === 'sale' ? providerRole : customerRole;
  const theirRole = c.direction === 'sale' ? customerRole : providerRole;
  const dirty = JSON.stringify(c) !== JSON.stringify(contract);

  const save = async () => {
    setSubmitted(true);
    if (Object.keys(errors).length || saving) return;
    setSaving(true);
    try { await onSave(normalizeContract(c)); } finally { setSaving(false); }
  };
  const print = () => {
    const normalized = normalizeContract(c);
    printHtml(`Договор № ${normalized.number}`, contractHtml(normalized, company), 'A4 portrait');
  };
  const fillFromClient = (id: string) => {
    const client = clients.find(x => x.id === id);
    if (!client) return;
    const kind = clientKind(client.type);
    setC(prev => ({
      ...prev, counterparty: client.name, counterpartyBinIin: client.bin_iin, counterpartyAddress: client.address ?? prev.counterpartyAddress,
      counterpartyKind: kind, counterpartyBasis: prev.counterpartyKind === kind && prev.counterpartyBasis ? prev.counterpartyBasis : defaultCounterpartyBasis(kind),
    }));
  };
  const changeKind = (kind: CounterpartyKind) => setC(prev => ({
    ...prev, counterpartyKind: kind,
    counterpartyBasis: prev.counterpartyBasis === defaultCounterpartyBasis(prev.counterpartyKind) ? defaultCounterpartyBasis(kind) : prev.counterpartyBasis,
  }));
  const parties = useMemo(() => contractParties(c, company), [c, company]);
  const kazakh = c.language !== 'ru';
  const text = (key: TextKey, label: string, hint?: ReactNode, placeholder?: string) => (
    <Field id={'contract-' + key} label={label} error={shownErrors[key]} hint={hint}>
      <Input id={'contract-' + key} value={c[key]} placeholder={placeholder} aria-invalid={Boolean(shownErrors[key])} onChange={e => set(key, e.target.value)} />
    </Field>
  );
  const date = (key: 'date' | 'startDate' | 'endDate', label: string, hint?: ReactNode) => (
    <Field id={'contract-' + key} label={label} error={shownErrors[key]} hint={hint}>
      <Input id={'contract-' + key} type="date" value={c[key]} aria-invalid={Boolean(shownErrors[key])} onChange={e => set(key, e.target.value)} />
    </Field>
  );
  const number = (key: 'amount' | 'paymentDays' | 'prepaymentPercent', label: string, hint?: ReactNode) => (
    <Field id={'contract-' + key} label={label} error={shownErrors[key]} hint={hint}>
      <Input id={'contract-' + key} inputMode="decimal" value={shown(c[key])} aria-invalid={Boolean(shownErrors[key])} onChange={e => set(key, parse(e.target.value))} />
    </Field>
  );

  // Called as functions, not rendered as components: a component defined in render would remount its inputs on every keystroke.
  /** Who signs for a legal entity: position and full name in the nominative, the genitive phrase is built automatically. */
  const signer = (prefix: 'company' | 'counterparty', party: PartyText) => {
    const override = c[`${prefix}Representative`];
    const manual = override !== '' || party.needsManualRepresentative || manualOpen[prefix];
    return (
      <>
        {text(`${prefix}SignerPosition`, 'Должность подписанта', undefined, 'Директор')}
        {text(`${prefix}Signer`, 'ФИО подписанта', 'Как в удостоверении: Серикова Айгерим Болатовна', 'Фамилия Имя Отчество')}
        <div className="md:col-span-2 space-y-2">
          {!manual && party.representative && (
            <p className="text-sm text-muted-foreground" data-testid={`${prefix}-representative`}>
              В договоре: «в лице {party.representative}» · <button type="button" className="underline" onClick={() => setManualOpen(m => ({ ...m, [prefix]: true }))}>изменить</button>
            </p>
          )}
          {manual && text(`${prefix}Representative`, 'В лице — как в договоре',
            override ? 'Оставьте пустым, чтобы составить автоматически' : party.needsManualRepresentative ? 'Не удалось определить падеж по ФИО — впишите фразу в родительном падеже' : 'Пусто — составляется автоматически',
            party.needsManualRepresentative ? 'директора Сериковой Айгерим Болатовны' : party.representative)}
        </div>
      </>
    );
  };
  /** Kazakh texts of a party; empty fields take common values from the dictionary, shown as placeholders. */
  const kazakhParty = (prefix: 'company' | 'counterparty', party: PartyText) => {
    const auto = contractParties({ ...c, [`${prefix}PositionKk`]: '', [`${prefix}BasisKk`]: '', counterpartyNameKk: '' }, company)[prefix];
    return (
      <>
        {prefix === 'counterparty' && text('counterpartyNameKk', 'Наименование на казахском', 'Пусто — по наименованию: «Ромашка» ЖШС', auto.nameKk)}
        {party.kind === 'legal' && text(`${prefix}PositionKk`, 'Должность на казахском', auto.positionKk ? 'Пусто — ' + auto.positionKk : 'Например: директор', auto.positionKk)}
        {party.kind !== 'individual' && text(`${prefix}BasisKk`, 'Основание на казахском', auto.basisKk ? 'Пусто — ' + auto.basisKk : 'Например: Жарғы, сенімхат', auto.basisKk)}
      </>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{isNew ? 'Новый договор' : `Договор № ${contract.number}`}</h1>
          {!isNew && <p className="text-sm text-muted-foreground mt-1">{contract.counterparty} · от {isoToDots(contract.date)} · <Badge variant="outline">{CONTRACT_STATUSES[contract.status]}</Badge></p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={print} disabled={Object.keys(errors).length > 0}><Printer className="h-4 w-4" />Печать</Button>
          {!isNew && <Button variant="outline" onClick={() => setConfirmDelete(true)}>Удалить</Button>}
          <Button onClick={save} disabled={saving || (!isNew && !dirty)}>{isNew ? 'Создать договор' : 'Сохранить'}</Button>
        </div>
      </div>

      {alerts.map(alert => (
        <Alert key={alert.text} variant={alert.level === 'danger' ? 'destructive' : 'default'}>
          <AlertTriangle className="h-4 w-4" /><AlertDescription>{alert.text}</AlertDescription>
        </Alert>
      ))}
      {submitted && Object.keys(errors).length > 0 && (
        <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertDescription>Исправьте отмеченные поля.</AlertDescription></Alert>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Договор</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          {text('number', 'Номер')}
          {date('date', 'Дата заключения')}
          {text('city', 'Место заключения', undefined, 'Алматы')}
          <Field id="contract-language" label="Язык договора">
            <Select value={c.language} onValueChange={v => set('language', v as ContractLanguage)}>
              <SelectTrigger id="contract-language"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CONTRACT_LANGUAGES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="contract-direction" label="Сторона договора">
            <Select value={c.direction} disabled={execution.records.length > 0}
              onValueChange={v => setC(prev => ({ ...prev, direction: v as Contract['direction'], vatRate: v === 'sale' && !company.vat_payer ? 'none' : prev.vatRate }))}>
              <SelectTrigger id="contract-direction"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CONTRACT_DIRECTIONS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="contract-type" label="Вид договора">
            <Select value={c.type} onValueChange={v => set('type', v as Contract['type'])}>
              <SelectTrigger id="contract-type"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CONTRACT_TYPES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="contract-status" label="Статус">
            <Select value={c.status} onValueChange={v => set('status', v as Contract['status'])}>
              <SelectTrigger id="contract-status"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CONTRACT_STATUSES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <p className="text-sm text-muted-foreground md:col-span-2 self-end">Вы — «{ourRole}», контрагент — «{theirRole}». Продажи и расходы привязываются только к действующим договорам.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Контрагент — {theirRole}</CardTitle>
          {clients.length > 0 && (
            <div className="max-w-sm pt-2">
              <Select value="" onValueChange={fillFromClient}>
                <SelectTrigger aria-label="Заполнить из клиентов"><SelectValue placeholder="Заполнить из списка клиентов" /></SelectTrigger>
                <SelectContent>{clients.map(x => <SelectItem key={x.id} value={x.id}>{x.name} · {x.bin_iin}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {text('counterparty', 'Наименование или ФИО', undefined, 'ТОО «Ромашка»')}
          <Field id="contract-counterpartyKind" label="Тип контрагента">
            <Select value={c.counterpartyKind} onValueChange={v => changeKind(v as CounterpartyKind)}>
              <SelectTrigger id="contract-counterpartyKind"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(COUNTERPARTY_KINDS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {text('counterpartyBinIin', c.counterpartyKind === 'legal' ? 'БИН' : 'ИИН')}
          {text('counterpartyAddress', 'Адрес')}
          {c.counterpartyKind === 'legal' && signer('counterparty', parties.counterparty)}
          {c.counterpartyKind !== 'individual' && text('counterpartyBasis', 'Действует на основании', 'В родительном падеже: Устава, доверенности № … от …')}
          {kazakh && kazakhParty('counterparty', parties.counterparty)}
          {text('counterpartyBank', 'Банк')}
          {text('counterpartyBik', 'БИК')}
          {text('counterpartyIban', 'ИИК (IBAN)')}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ваша сторона — {ourRole}</CardTitle>
          <CardDescription>Наименование, БИН/ИИН и банковские реквизиты берутся из <Link className="underline" to="/settings?tab=company">реквизитов компании</Link>.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {company.entity_type !== 'ip' && signer('company', parties.company)}
          {text('companyBasis', 'Действует на основании', 'В родительном падеже: Устава, доверенности № … от …')}
          {kazakh && kazakhParty('company', parties.company)}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Предмет и условия</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="md:col-span-3">
            <Field id="contract-subject" label="Предмет договора" error={shownErrors.subject}
              hint={c.type === 'supply' ? 'Например: компьютерная техника и комплектующие' : c.type === 'lease' ? 'Например: нежилое помещение площадью 45 м² по адресу …' : 'Например: разработка и сопровождение сайта'}>
              <Textarea id="contract-subject" rows={3} value={c.subject} aria-invalid={Boolean(shownErrors.subject)} onChange={e => set('subject', e.target.value)} />
            </Field>
          </div>
          {kazakh && (
            <div className="md:col-span-3">
              <Field id="contract-subjectKk" label="Предмет договора на казахском" error={shownErrors.subjectKk} hint="Например: сайтты әзірлеу және сүйемелдеу">
                <Textarea id="contract-subjectKk" rows={3} value={c.subjectKk} aria-invalid={Boolean(shownErrors.subjectKk)} onChange={e => set('subjectKk', e.target.value)} />
              </Field>
            </div>
          )}
          {number('amount', 'Сумма договора с НДС, ₸', c.amount === 0 ? '0 — сумма определяется счетами и актами (рамочный договор)' : undefined)}
          <div>
            <VatRateSelect id="contract-vatRate" value={c.vatRate} onChange={v => set('vatRate', v)} amount={Number.isFinite(c.amount) ? c.amount : undefined}
              restrictToPayer={c.direction === 'sale'} vatPayer={Boolean(company.vat_payer)} />
            {shownErrors.vatRate && <p className="text-xs text-destructive mt-1" role="alert">{shownErrors.vatRate}</p>}
          </div>
          {number('paymentDays', c.type === 'lease' ? 'Оплата аренды, дней после месяца' : 'Срок оплаты, календарных дней')}
          {date('startDate', 'Начало действия')}
          {date('endDate', 'Окончание действия', 'Оставьте пустым — «до полного исполнения обязательств»')}
          {c.type !== 'lease' && number('prepaymentPercent', 'Предоплата, %')}
          <div className="md:col-span-3">
            <Field id="contract-notes" label="Особые условия" error={shownErrors.notes} hint="Попадут в договор отдельным пунктом">
              <Textarea id="contract-notes" rows={2} value={c.notes} onChange={e => set('notes', e.target.value)} />
            </Field>
          </div>
          {kazakh && c.notes.trim() !== '' && (
            <div className="md:col-span-3">
              <Field id="contract-notesKk" label="Особые условия на казахском" error={shownErrors.notesKk}>
                <Textarea id="contract-notesKk" rows={2} value={c.notesKk} aria-invalid={Boolean(shownErrors.notesKk)} onChange={e => set('notesKk', e.target.value)} />
              </Field>
            </div>
          )}
          {c.type === 'lease' && <p className="text-sm text-muted-foreground md:col-span-3">Аренду недвижимости на срок от года может потребоваться зарегистрировать в органах юстиции — уточните у юриста.</p>}
        </CardContent>
      </Card>

      {!isNew && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Исполнение</CardTitle>
            <CardDescription>
              По {contract.direction === 'sale' ? <Link className="underline" to="/sales">продажам</Link> : <Link className="underline" to="/expenses">расходам</Link>}, привязанным к договору.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Сумма договора', contract.amount > 0 ? money(contract.amount) : 'не фиксирована'],
                ['Исполнено', money(execution.done) + (execution.percent !== null ? ` · ${execution.percent.toLocaleString('ru-RU')}%` : '')],
                ['Оплачено', money(execution.paid)],
                [execution.remaining !== null && execution.remaining < 0 ? 'Превышение' : 'Остаток', execution.remaining === null ? '—' : money(Math.abs(execution.remaining))],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border bg-muted/40 p-3">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className="text-lg font-semibold tabular-nums" data-testid={'execution-' + label}>{value}</div>
                </div>
              ))}
            </div>
            {execution.percent !== null && (
              <div className="h-2 rounded bg-muted" aria-hidden><div className={'h-2 rounded ' + (execution.overrun ? 'bg-destructive' : 'bg-primary')} style={{ width: Math.min(100, execution.percent) + '%' }} /></div>
            )}
            {execution.records.length === 0 ? <p className="text-sm text-muted-foreground">Пока нет привязанных операций. Выберите договор при добавлении {contract.direction === 'sale' ? 'продажи' : 'расхода'}.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-muted-foreground"><th className="p-2">Дата</th><th className="p-2">Документ</th><th className="p-2 text-right">Сумма</th><th className="p-2">Статус</th></tr></thead>
                  <tbody>{(execution.records as LinkedOperation[]).map(r => (
                    <tr key={r.id} className="border-t"><td className="p-2 whitespace-nowrap">{r.date}</td><td className="p-2">{r.label}</td><td className="p-2 text-right tabular-nums whitespace-nowrap">{money(r.amount)}</td><td className="p-2">{r.status}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">Печатная форма — типовой договор по законодательству Республики Казахстан. Перед подписанием проверьте условия под вашу сделку.</p>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Удалить договор № {contract.number}?</DialogTitle>
            <DialogDescription>
              {execution.records.length
                ? `К договору привязано операций: ${execution.records.length}. Удалить его нельзя — отметьте договор исполненным или расторгнутым.`
                : 'Договор будет удалён без возможности восстановления.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>Отмена</Button>
            <Button variant="destructive" disabled={execution.records.length > 0} onClick={() => { setConfirmDelete(false); void onDelete(); }}>Удалить</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
