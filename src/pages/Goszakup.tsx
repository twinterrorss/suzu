// Goszakup (stage 7): the company's contracts with state customers from the portal, lot search and
// counterparty checks. Data comes from goszakup.gov.kz open data through our proxy.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ExternalLink, FileInput, Loader2, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { useCollection } from '@/hooks/useCollection';
import { isValidBinIin } from '@/lib/companyRequisites';
import { CONTRACT_STATUSES, isoToDots, todayIso, type Contract, type ContractRequisites } from '@/utils/contracts';
import {
  actAmount, announceUrl, checkCounterparty, contractFromGoszakup, contractNumber, contractStatus, contractSubject, contractSummary,
  customerName, dateTime, day, fetchContracts, findImported, isAmendment, liveActs, openStatuses, proxyCall, regions, searchLots,
  SUPPLIER_TYPES, type CounterpartyCheck, type GoszakupCall, type GzContract, type GzLot,
} from '@/utils/goszakup';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const money = (value: number | null | undefined) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value ?? 0) + ' ₸';
const message = (error: unknown) => error instanceof Error ? error.message : 'Неизвестная ошибка';

/** A proxy call with the current app session token. */
function useGoszakupCall(): GoszakupCall {
  return useCallback(async (op, variables) => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error('Сессия приложения истекла — войдите снова.');
    return proxyCall({ apiUrl: import.meta.env.VITE_SUPABASE_URL, accessToken: data.session.access_token })(op, variables);
  }, []);
}

const Goszakup = () => {
  const { profile } = useAuth();
  const { isDemo } = useDemoMode();
  const company: ContractRequisites = profile ?? {};
  return (
    <PageContainer>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">Госзакупки</h1>
        <p className="text-sm text-muted-foreground mt-1">Договоры вашей компании с государственными заказчиками, поиск открытых закупок и проверка контрагентов по открытым данным портала goszakup.gov.kz.</p>
      </div>
      {isDemo ? <Alert><AlertDescription>В деморежиме данные портала госзакупок недоступны.</AlertDescription></Alert> : (
        <Tabs defaultValue="contracts">
          <TabsList className="mb-4 flex h-auto flex-wrap justify-start">
            <TabsTrigger value="contracts">Мои договоры</TabsTrigger>
            <TabsTrigger value="lots">Поиск закупок</TabsTrigger>
            <TabsTrigger value="check">Проверка контрагента</TabsTrigger>
          </TabsList>
          <TabsContent value="contracts"><MyContracts company={company} /></TabsContent>
          <TabsContent value="lots"><LotSearch /></TabsContent>
          <TabsContent value="check"><CounterpartyCheckTab /></TabsContent>
        </Tabs>
      )}
    </PageContainer>
  );
};

function MyContracts({ company }: { company: ContractRequisites }) {
  const call = useGoszakupCall();
  const navigate = useNavigate();
  const [contracts, , contractsQuery] = useCollection<Contract>('contracts');
  const [list, setList] = useState<GzContract[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const biin = company.bin_iin ?? '';

  const load = useCallback(async () => {
    setBusy(true); setError(null);
    try { setList(await fetchContracts(call, biin)); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }, [call, biin]);
  const started = useRef(false);
  useEffect(() => { if (biin && !started.current) { started.current = true; void load(); } }, [biin, load]);

  const main = useMemo(() => (list ?? []).filter(c => !isAmendment(c)), [list]);
  const amendments = useMemo(() => {
    const counts = new Map<number, number>();
    for (const c of list ?? []) if (isAmendment(c) && c.parentId) counts.set(c.parentId, (counts.get(c.parentId) ?? 0) + 1);
    return counts;
  }, [list]);
  const running = main.filter(c => contractStatus(c) === 'active');
  const totals = running.reduce((t, c) => { const s = contractSummary(c); return { amount: t.amount + s.amount, paid: t.paid + s.paid, remaining: t.remaining + s.remaining }; }, { amount: 0, paid: 0, remaining: 0 });

  if (!biin) return <Alert><AlertDescription>Укажите ИИН/БИН компании в <Link className="underline" to="/settings">реквизитах</Link>: по нему ищутся ваши договоры на портале.</AlertDescription></Alert>;

  const importContract = (c: GzContract) => navigate('/contracts/new', { state: { draft: contractFromGoszakup(c, { company, existing: contracts }) } });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Договоры, где ваша компания (БИН/ИИН {biin}) — поставщик. Данные портала обновляются с задержкой до суток.</p>
        <Button variant="outline" disabled={busy} onClick={() => void load()} data-testid="gz-reload">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Обновить
        </Button>
      </div>
      {error && <Alert variant="destructive"><AlertDescription data-testid="gz-error">{error}</AlertDescription></Alert>}
      {busy && !list && <p role="status">Загружаем договоры с портала…</p>}
      {list && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Действующие', String(running.length)],
              ['Сумма действующих', money(totals.amount)],
              ['Оплачено по действующим', money(totals.paid)],
              ['Осталось получить', money(totals.remaining)],
            ].map(([label, value]) => (
              <Card key={label}>
                <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
                <CardContent><div className="text-2xl font-bold tabular-nums" data-testid={'gz-' + label}>{value}</div></CardContent>
              </Card>
            ))}
          </div>
          {!main.length ? <p>На портале нет договоров, где ваша компания — поставщик.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="gz-contracts">
                <thead><tr className="text-left text-muted-foreground">
                  <th className="p-2">Договор</th><th className="p-2">Заказчик и предмет</th><th className="p-2 text-right">Сумма</th>
                  <th className="p-2 text-right">Оплачено</th><th className="p-2">Срок</th><th className="p-2">Статус</th><th className="p-2"></th>
                </tr></thead>
                <tbody>
                  {main.map(c => {
                    const s = contractSummary(c);
                    const imported = contractsQuery.isLoading ? undefined : findImported(contracts, c);
                    const end = day(c.ecEndDate) || day(c.contractEndDate);
                    const extra = amendments.get(c.id) ?? 0;
                    return (
                      <tr key={c.id} className="border-t align-top">
                        <td className="p-2 whitespace-nowrap">
                          № {contractNumber(c)}
                          <div className="text-xs text-muted-foreground">от {isoToDots(day(c.signDate)) || '—'}</div>
                          {c.trdBuyId ? <a className="text-xs underline inline-flex items-center gap-1" href={announceUrl(c.trdBuyId)} target="_blank" rel="noreferrer">объявл. {c.trdBuyNumberAnno}<ExternalLink className="h-3 w-3" /></a> : null}
                        </td>
                        <td className="p-2 min-w-[16rem]">
                          <div>{customerName(c)}</div>
                          <div className="text-xs text-muted-foreground line-clamp-2">{contractSubject(c)}</div>
                          <Details contract={c} amendments={extra} />
                        </td>
                        <td className="p-2 text-right tabular-nums whitespace-nowrap">{money(s.amount)}</td>
                        <td className="p-2 text-right tabular-nums whitespace-nowrap">{money(s.paid)}<div className="text-xs text-muted-foreground">актов: {s.approvedActs}/{s.acts}</div></td>
                        <td className="p-2 whitespace-nowrap">{end ? isoToDots(end) : '—'}</td>
                        <td className="p-2"><Badge variant="outline">{c.RefContractStatus?.nameRu || CONTRACT_STATUSES[contractStatus(c)]}</Badge></td>
                        <td className="p-2 whitespace-nowrap">
                          {imported
                            ? <Link className="underline text-sm" to={'/contracts/' + imported.id}>Открыть в договорах</Link>
                            : <Button size="sm" variant="outline" disabled={contractsQuery.isLoading} onClick={() => importContract(c)} data-testid={'gz-import-' + c.id}><FileInput className="h-4 w-4" />В договоры</Button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Details({ contract, amendments }: { contract: GzContract; amendments: number }) {
  const acts = liveActs(contract);
  const payments = contract.ContractPayment ?? [];
  if (!acts.length && !payments.length && !amendments) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted-foreground">Акты ({acts.length}), платежи ({payments.length}){amendments ? `, доп. соглашения (${amendments})` : ''}</summary>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {acts.length > 0 && <div>
          <div className="font-medium mb-1">Акты</div>
          <ul className="space-y-1">{acts.map(a => <li key={a.id}>№ {a.numberAct ?? '—'} от {isoToDots(day(a.aktDate)) || '—'} · {money(actAmount(a))} · {a.approveDate ? `утверждён ${isoToDots(day(a.approveDate))}` : (a.statusNameRu ?? 'не утверждён')}</li>)}</ul>
        </div>}
        {payments.length > 0 && <div>
          <div className="font-medium mb-1">Платежи</div>
          <ul className="space-y-1">{[...payments].sort((a, b) => (a.payDate ?? '').localeCompare(b.payDate ?? '')).map(p => <li key={p.id}>{isoToDots(day(p.payDate)) || '—'} · {money(p.paySum)}</li>)}</ul>
        </div>}
      </div>
    </details>
  );
}

function LotSearch() {
  const call = useGoszakupCall();
  const [text, setText] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [lots, setLots] = useState<GzLot[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const statuses = useRef<number[] | null>(null);
  const lastQuery = useRef<{ text: string; statuses: number[] } | null>(null);

  const run = async (more: boolean) => {
    setBusy(true); setError(null);
    try {
      let q = lastQuery.current;
      if (!more || !q) {
        let ids: number[] = [];
        if (onlyOpen) {
          if (!statuses.current) statuses.current = openStatuses(await call('ref', { name: 'ref_lots_status' }).catch(() => null));
          ids = statuses.current;
        }
        q = { text: text.trim(), statuses: ids };
        lastQuery.current = q;
      }
      const page = await searchLots(call, { ...q, after: more ? next : null });
      setLots(prev => more && prev ? [...prev, ...page.items] : page.items);
      setNext(page.next);
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim().length >= 2) void run(false); };

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-end gap-3" onSubmit={submit}>
        <div className="w-full sm:max-w-md space-y-1">
          <Label htmlFor="gz-text">Что ищем</Label>
          <Input id="gz-text" placeholder="Например: бумага офисная, уборка помещений" value={text} maxLength={100} onChange={e => setText(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm pb-2"><Checkbox checked={onlyOpen} onCheckedChange={v => setOnlyOpen(v === true)} />Только открытые закупки</label>
        <Button type="submit" disabled={busy || text.trim().length < 2} data-testid="gz-search">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}Найти</Button>
      </form>
      <p className="text-xs text-muted-foreground">Поиск по названию и описанию лотов с учётом словоформ. Подать заявку можно только на портале с ЭЦП.</p>
      {error && <Alert variant="destructive"><AlertDescription data-testid="gz-error">{error}</AlertDescription></Alert>}
      {lots && (!lots.length ? <p>Ничего не найдено.</p> : (
        <ul className="space-y-3" data-testid="gz-lots">
          {lots.map(lot => (
            <li key={lot.id} className="rounded-md border p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <div className="font-medium">{lot.nameRu || 'Без названия'}</div>
                <div className="font-semibold tabular-nums whitespace-nowrap">{money(lot.amount)}</div>
              </div>
              {lot.descriptionRu && lot.descriptionRu !== lot.nameRu && <div className="text-sm text-muted-foreground line-clamp-2">{lot.descriptionRu}</div>}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>{lot.customerNameRu ?? '—'}</span>
                {regions(lot.plnPointKatoList).length > 0 && <span>{regions(lot.plnPointKatoList).join(', ')}</span>}
                {lot.TrdBuy?.RefTradeMethods?.nameRu && <span>{lot.TrdBuy.RefTradeMethods.nameRu}</span>}
                {lot.TrdBuy?.endDate && <span>Приём заявок до {dateTime(lot.TrdBuy.endDate)}</span>}
                {lot.RefLotsStatus?.nameRu && <Badge variant="outline">{lot.RefLotsStatus.nameRu}</Badge>}
              </div>
              {lot.trdBuyId && <a className="mt-2 inline-flex items-center gap-1 text-sm underline" href={announceUrl(lot.trdBuyId)} target="_blank" rel="noreferrer">Объявление № {lot.trdBuyNumberAnno ?? lot.TrdBuy?.numberAnno} на портале<ExternalLink className="h-3 w-3" /></a>}
            </li>
          ))}
        </ul>
      ))}
      {lots && next !== null && <Button variant="outline" disabled={busy} onClick={() => void run(true)} data-testid="gz-more">Показать ещё</Button>}
    </div>
  );
}

function CounterpartyCheckTab() {
  const call = useGoszakupCall();
  const [biin, setBiin] = useState('');
  const [result, setResult] = useState<{ biin: string; check: CounterpartyCheck } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = isValidBinIin(biin.trim());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const id = biin.trim();
    if (!isValidBinIin(id)) return;
    setBusy(true); setError(null);
    try { setResult({ biin: id, check: await checkCounterparty(call, id) }); } catch (err) { setError(message(err)); } finally { setBusy(false); }
  };
  const s = result?.check.subject;
  const today = todayIso();
  const activeRnu = result?.check.rnu.filter(r => !day(r.endDate) || day(r.endDate) >= today) ?? [];

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => void submit(e)}>
        <div className="w-full sm:max-w-xs space-y-1">
          <Label htmlFor="gz-biin">БИН/ИИН контрагента</Label>
          <Input id="gz-biin" inputMode="numeric" maxLength={12} value={biin} onChange={e => setBiin(e.target.value.replace(/\D/g, ''))} />
        </div>
        <Button type="submit" disabled={busy || !valid} data-testid="gz-check">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}Проверить</Button>
      </form>
      {biin.length === 12 && !valid && <p className="text-sm text-destructive">Неверная контрольная цифра БИН/ИИН</p>}
      {error && <Alert variant="destructive"><AlertDescription data-testid="gz-error">{error}</AlertDescription></Alert>}
      {result && (
        <div className="grid gap-4 lg:grid-cols-2" data-testid="gz-check-result">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Реестр участников госзакупок</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-1">
              {!s ? <p>БИН/ИИН {result.biin} не зарегистрирован на портале госзакупок.</p> : <>
                <div className="font-medium">{s.nameRu || s.fullNameRu}</div>
                {s.typeSupplier ? <div>{SUPPLIER_TYPES[s.typeSupplier] ?? '—'}{s.markResident === 0 ? ', нерезидент' : ''}</div> : null}
                <div className="flex flex-wrap gap-1 pt-1">
                  {s.supplier === 1 && <Badge variant="secondary">Поставщик</Badge>}
                  {s.customer === 1 && <Badge variant="secondary">Заказчик</Badge>}
                  {s.markSmallEmployer === 1 && <Badge variant="secondary">Малое предпринимательство</Badge>}
                  {s.markPatronymicProducer === 1 && <Badge variant="secondary">Отечественный товаропроизводитель</Badge>}
                  {s.markPatronymicSupplyer === 1 && <Badge variant="secondary">Отечественный поставщик</Badge>}
                </div>
                {s.regdate && <div className="text-muted-foreground">На портале с {isoToDots(day(s.regdate))}</div>}
                {(s.Address ?? []).slice(0, 2).map((a, i) => a.address ? <div key={i} className="text-muted-foreground">{a.address}</div> : null)}
                {[s.phone, s.email, s.website].filter(Boolean).length > 0 && <div className="text-muted-foreground">{[s.phone, s.email, s.website].filter(Boolean).join(' · ')}</div>}
              </>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Реестр недобросовестных поставщиков</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-2" data-testid="gz-rnu">
              {activeRnu.length ? <>
                <p className="flex gap-2 text-destructive font-medium"><AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />Включён в реестр недобросовестных поставщиков</p>
                <ul className="space-y-1">{activeRnu.map(r => <li key={r.id}>с {isoToDots(day(r.startDate)) || '—'} по {isoToDots(day(r.endDate)) || '—'}</li>)}</ul>
              </> : <p className="flex gap-2 text-green-700 dark:text-green-400"><CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />Сейчас в реестре не значится{result.check.rnu.length ? ` (прошлых записей: ${result.check.rnu.length})` : ''}</p>}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export default Goszakup;
