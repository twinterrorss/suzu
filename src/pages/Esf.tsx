import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Plus, RefreshCw, Search } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import EsfEditor from '@/components/esf/EsfEditor';
import EsfSendDialog from '@/components/esf/EsfSendDialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { track, countOf } from '@/lib/analytics';
import { useCollection } from '@/hooks/useCollection';
import type { Sale } from '@/hooks/useSalesLogic';
import type { Contract } from '@/utils/contracts';
import {
  ESF_DEADLINE_DAYS, ESF_STATUSES, esfFromSale, esfTotals, esfWarnings, isoToDots, newEsf,
  type Esf, type EsfClient, type EsfCompany, type EsfStatus,
} from '@/utils/esf';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const money = (value: number) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value) + ' ₸';
const STATUS_VARIANT: Record<EsfStatus, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  draft: 'outline', exported: 'secondary', sent: 'secondary', registered: 'default', failed: 'destructive', revoked: 'destructive',
};

const EsfPage = () => {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { profile, user } = useAuth();
  const { isDemo } = useDemoMode();
  const [list, saveList, query] = useCollection<Esf>('esf');
  const [sales, , salesQuery] = useCollection<Sale>('sales');
  const [contracts, , contractsQuery] = useCollection<Contract>('contracts');
  const [clients, setClients] = useState<EsfClient[] | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | EsfStatus>('all');
  const [refreshing, setRefreshing] = useState(false);
  const company: EsfCompany = profile ?? {};
  const saleId = params.get('sale') ?? '';

  useEffect(() => {
    let active = true;
    if (isDemo || !user) { setClients([]); return; }
    void supabase.from('clients').select('name, bin_iin, type, address, country').eq('user_id', user.id)
      .then(({ data }) => { if (active) setClients(data ?? []); });
    return () => { active = false; };
  }, [isDemo, user]);

  const loading = query.isLoading || salesQuery.isLoading || contractsQuery.isLoading;
  const failed = query.error || salesQuery.error || contractsQuery.error;
  const retry = () => { void query.refetch(); void salesQuery.refetch(); void contractsQuery.refetch(); };
  const saleContracts = useMemo(() => contracts.filter(c => c.direction === 'sale' && c.status !== 'draft'), [contracts]);

  if (id) {
    const isNew = id === 'new';
    const esf = isNew ? null : list.find(x => x.id === id);
    const sale = saleId ? sales.find(s => s.id === saleId) : undefined;
    const save = async (next: Esf) => {
      const stamped = { ...next, updatedAt: new Date().toISOString() };
      if (list.some(x => x.id !== next.id && x.num === next.num)) { toast.error(`ЭСФ с номером ${next.num} уже есть`); return false; }
      const ok = await saveList(rows => rows.some(x => x.id === next.id) ? rows.map(x => x.id === next.id ? stamped : x) : [stamped, ...rows]);
      if (ok) { if (isNew) track('esf_created', { customer: next.customerKind, source: next.saleId ? 'sale' : next.contractId ? 'contract' : 'manual', total: countOf(list.length + 1) }); toast.success(isNew ? 'ЭСФ создан' : 'ЭСФ сохранён'); if (isNew) navigate('/esf/' + next.id, { replace: true }); }
      return ok;
    };
    const remove = async () => {
      if (await saveList(rows => rows.filter(x => x.id !== id))) { toast.success('ЭСФ удалён'); navigate('/esf'); }
    };
    const issued = sale ? list.find(x => x.saleId === sale.id && x.status !== 'revoked') : undefined;
    return (
      <PageContainer>
        <div className="mb-4"><Link className="text-sm underline" to="/esf">← Все ЭСФ</Link></div>
        {loading || (isNew && saleId && clients === null) ? <p role="status">Загрузка…</p>
          : failed ? <p role="alert">Не удалось загрузить данные. <Button variant="outline" onClick={retry}>Повторить</Button></p>
          : !isNew && !esf ? <p role="alert">ЭСФ не найден.</p>
          : isNew && saleId && !sale ? <p role="alert">Продажа не найдена.</p>
          : isNew && issued ? <p role="alert">По этой продаже уже есть <Link className="underline" to={'/esf/' + issued.id}>ЭСФ № {issued.num}</Link>.</p>
          : <NewOrExisting key={esf ? esf.id + esf.updatedAt : 'new' + saleId}
              build={() => esf ?? (sale ? esfFromSale({ sale, company, existing: list, clients: clients ?? [], contracts }) : newEsf({ company, existing: list }))}
              isNew={!esf} company={company} contracts={saleContracts} onSave={save} onDelete={remove} />}
      </PageContainer>
    );
  }

  const needle = search.trim().toLocaleLowerCase('ru');
  const visible = list.filter(x => (status === 'all' || x.status === status)
    && (!needle || [x.num, x.customerName, x.customerBinIin, x.registrationNumber].some(v => v.toLocaleLowerCase('ru').includes(needle))));
  const overdue = list.filter(x => esfWarnings(x, company).some(w => w.includes('календарных дней')));
  const count = (s: EsfStatus) => list.filter(x => x.status === s).length;
  const pending = list.filter(x => x.status === 'sent' && x.esfId);
  const saveResults = (updated: Esf[]) => saveList(rows => rows.map(x => {
    const u = updated.find(y => y.id === x.id);
    return u ? { ...u, updatedAt: new Date().toISOString() } : x;
  }));

  return (
    <PageContainer>
      <div className="mb-6 flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Электронные счета-фактуры</h1>
          <p className="text-sm text-muted-foreground mt-1">ЭСФ по продажам: заполнение по форме 2026 года, проверка по схеме ИС ЭСФ и выгрузка XML для загрузки на esf.gov.kz.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {pending.length > 0 && <Button variant="outline" onClick={() => setRefreshing(true)} data-testid="esf-refresh-all"><RefreshCw className="h-4 w-4" />Обновить статусы ({pending.length})</Button>}
          <Button disabled={loading || !!failed} onClick={() => navigate('/esf/new')}><Plus className="h-4 w-4" />Новый ЭСФ</Button>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5 mb-6">
        {[
          ['Черновики', String(count('draft'))],
          ['Выгружены или отправлены', String(count('exported') + count('sent'))],
          ['Зарегистрированы', String(count('registered'))],
          [`Черновики старше ${ESF_DEADLINE_DAYS} дней`, String(overdue.length)],
          ['Не приняты ИС ЭСФ', String(count('failed'))],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
            <CardContent><div className="text-2xl font-bold tabular-nums" data-testid={'esf-' + label}>{value}</div></CardContent>
          </Card>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input aria-label="Поиск ЭСФ" className="pl-8" placeholder="Номер, получатель, БИН" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={status} onValueChange={v => setStatus(v as typeof status)}>
          <SelectTrigger className="w-full sm:w-56" aria-label="Статус"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Все статусы</SelectItem>{Object.entries(ESF_STATUSES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {loading ? <p role="status">Загрузка…</p> : failed ? (
        <p role="alert">Не удалось загрузить данные. <Button variant="outline" onClick={retry}>Повторить</Button></p>
      ) : !list.length ? <p>ЭСФ пока нет. Выпишите первый кнопкой «Новый ЭСФ» или из меню продажи.</p> : !visible.length ? <p>Ничего не найдено.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground">
              <th className="p-2">Номер</th><th className="p-2">Оборот</th><th className="p-2">Получатель</th><th className="p-2 text-right">Сумма с НДС</th><th className="p-2">Статус</th>
            </tr></thead>
            <tbody>
              {visible.map(x => (
                <tr key={x.id} className="border-t align-top">
                  <td className="p-2 whitespace-nowrap"><Link className="underline" to={'/esf/' + x.id}>№ {x.num}</Link><div className="text-xs text-muted-foreground">от {isoToDots(x.date)}</div></td>
                  <td className="p-2 whitespace-nowrap">{isoToDots(x.turnoverDate)}</td>
                  <td className="p-2">{x.customerKind === 'retail' ? 'Розничная реализация' : x.customerName}{x.customerBinIin && <div className="text-xs text-muted-foreground">{x.customerBinIin}</div>}</td>
                  <td className="p-2 text-right tabular-nums whitespace-nowrap">{money(esfTotals(x).gross)}</td>
                  <td className="p-2"><Badge variant={STATUS_VARIANT[x.status]}>{ESF_STATUSES[x.status]}</Badge>{x.registrationNumber && <div className="text-xs text-muted-foreground mt-1">{x.registrationNumber}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {refreshing && <EsfSendDialog open mode="refresh" esfs={pending} company={company} onOpenChange={o => { if (!o) setRefreshing(false); }} onResults={saveResults} />}
    </PageContainer>
  );
};

function NewOrExisting({ build, ...rest }: {
  build: () => Esf; isNew: boolean; company: EsfCompany; contracts: Contract[];
  onSave: (e: Esf) => Promise<boolean>; onDelete: () => Promise<void>;
}) {
  const [initial] = useState(build);
  return <EsfEditor esf={initial} {...rest} />;
}

export default EsfPage;
