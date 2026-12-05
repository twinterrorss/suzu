import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import ContractEditor, { type LinkedOperation } from '@/components/contracts/ContractEditor';
import { useAuth } from '@/contexts/auth';
import { useCollection } from '@/hooks/useCollection';
import type { Sale } from '@/hooks/useSalesLogic';
import type { Expense } from '@/pages/Expenses';
import {
  CONTRACT_DIRECTIONS, CONTRACT_STATUSES, CONTRACT_TYPES, contractAlerts, contractExecution, isoToDots, newContract,
  type Contract, type ContractDirection, type ContractRequisites, type ContractStatus,
} from '@/utils/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { signedAmount } from '@/lib/returns';

const money = (value: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value) + ' ₸';
const STATUS_VARIANT: Record<ContractStatus, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  draft: 'outline', active: 'default', completed: 'secondary', terminated: 'destructive',
};

const Contracts = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { profile } = useAuth();
  const [contracts, saveContracts, query] = useCollection<Contract>('contracts');
  const [sales, , salesQuery] = useCollection<Sale>('sales');
  const [expenses, , expensesQuery] = useCollection<Expense>('expenses');
  const [search, setSearch] = useState('');
  const [direction, setDirection] = useState<'all' | ContractDirection>('all');
  const [status, setStatus] = useState<'all' | ContractStatus>('all');
  const company: ContractRequisites = profile ?? {};

  const operations = useMemo(() => ({
    sale: sales.map((s): LinkedOperation => ({ id: s.id, date: s.date, amount: signedAmount(s), status: s.status, contractId: s.contractId, label: `${s.isReturn ? 'Возврат' : 'Продажа'} ${s.invoiceNumber} · ${s.client}` })),
    purchase: expenses.map((x): LinkedOperation => ({ id: x.id, date: x.date, amount: signedAmount(x), status: x.status, contractId: x.contractId, label: `${x.title} · ${x.category}` })),
  }), [sales, expenses]);
  const rows = useMemo(() => contracts.map(contract => {
    const execution = contractExecution(contract, operations[contract.direction]);
    return { contract, execution, alerts: contractAlerts(contract, execution) };
  }), [contracts, operations]);

  const loading = query.isLoading || salesQuery.isLoading || expensesQuery.isLoading;
  const failed = query.error || salesQuery.error || expensesQuery.error;
  const retry = () => { void query.refetch(); void salesQuery.refetch(); void expensesQuery.refetch(); };

  if (id) {
    const isNew = id === 'new';
    const contract = isNew ? null : contracts.find(c => c.id === id);
    const save = async (next: Contract) => {
      const stamped = { ...next, updatedAt: new Date().toISOString() };
      const duplicate = contracts.some(c => c.id !== next.id && c.direction === next.direction && c.number === next.number && c.counterparty === next.counterparty);
      if (duplicate) { toast.error(`Договор № ${next.number} с этим контрагентом уже есть`); return false; }
      const ok = await saveContracts(list => isNew ? [stamped, ...list] : list.map(c => c.id === next.id ? stamped : c));
      if (ok) { toast.success(isNew ? 'Договор создан' : 'Договор сохранён'); if (isNew) navigate('/contracts/' + next.id, { replace: true }); }
      return ok;
    };
    const remove = async () => {
      if (await saveContracts(list => list.filter(c => c.id !== id))) { toast.success('Договор удалён'); navigate('/contracts'); }
    };
    return (
      <PageContainer>
        <div className="mb-4"><Link className="text-sm underline" to="/contracts">← Все договоры</Link></div>
        {loading ? <p role="status">Загрузка…</p>
          : failed ? <p role="alert">Не удалось загрузить данные. <Button variant="outline" onClick={retry}>Повторить</Button></p>
          : !isNew && !contract ? <p role="alert">Договор не найден.</p>
          : <NewOrExisting key={contract ? contract.id + contract.updatedAt : 'new'} contract={contract ?? null} contracts={contracts}
              draft={isNew ? draftFromState(location.state) : null}
              company={company} operations={operations} onSave={save} onDelete={remove} />}
      </PageContainer>
    );
  }

  const needle = search.trim().toLocaleLowerCase('ru');
  const visible = rows.filter(({ contract: c }) =>
    (direction === 'all' || c.direction === direction) && (status === 'all' || c.status === status)
    && (!needle || [c.number, c.counterparty, c.counterpartyBinIin, c.subject].some(v => v.toLocaleLowerCase('ru').includes(needle))));
  const active = rows.filter(r => r.contract.status === 'active');
  const attention = rows.filter(r => r.alerts.length > 0);
  const remaining = (dir: ContractDirection) => active.filter(r => r.contract.direction === dir && r.execution.remaining !== null)
    .reduce((sum, r) => sum + Math.max(0, r.execution.remaining ?? 0), 0);

  return (
    <PageContainer>
      <div className="mb-6 flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Договоры</h1>
          <p className="text-sm text-muted-foreground mt-1">Реестр договоров с покупателями и поставщиками: сроки, исполнение по продажам и расходам, печать типового договора.</p>
        </div>
        <Button disabled={loading || !!failed} onClick={() => navigate('/contracts/new')}><Plus className="h-4 w-4" />Новый договор</Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-6">
        {[
          ['Действующие', String(active.length)],
          ['Требуют внимания', String(attention.length)],
          ['Осталось исполнить покупателям', money(remaining('sale'))],
          ['Осталось получить от поставщиков', money(remaining('purchase'))],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
            <CardContent><div className="text-2xl font-bold tabular-nums" data-testid={'contracts-' + label}>{value}</div></CardContent>
          </Card>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input aria-label="Поиск договоров" className="pl-8" placeholder="Номер, контрагент, БИН, предмет" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={direction} onValueChange={v => setDirection(v as typeof direction)}>
          <SelectTrigger className="w-full sm:w-48" aria-label="Сторона"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Все стороны</SelectItem>{Object.entries(CONTRACT_DIRECTIONS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={status} onValueChange={v => setStatus(v as typeof status)}>
          <SelectTrigger className="w-full sm:w-44" aria-label="Статус"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Все статусы</SelectItem>{Object.entries(CONTRACT_STATUSES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {loading ? <p role="status">Загрузка…</p> : failed ? (
        <p role="alert">Не удалось загрузить данные. <Button variant="outline" onClick={retry}>Повторить</Button></p>
      ) : !contracts.length ? <p>Договоров пока нет.</p> : !visible.length ? <p>Ничего не найдено.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground">
              <th className="p-2">Номер</th><th className="p-2">Контрагент</th><th className="p-2">Вид</th><th className="p-2 text-right">Сумма</th>
              <th className="p-2 text-right">Исполнено</th><th className="p-2">Действует до</th><th className="p-2">Статус</th>
            </tr></thead>
            <tbody>
              {visible.map(({ contract: c, execution, alerts }) => (
                <tr key={c.id} className="border-t align-top">
                  <td className="p-2 whitespace-nowrap"><Link className="underline" to={'/contracts/' + c.id}>№ {c.number}</Link><div className="text-xs text-muted-foreground">от {isoToDots(c.date)}</div></td>
                  <td className="p-2">{c.counterparty}<div className="text-xs text-muted-foreground">{CONTRACT_DIRECTIONS[c.direction]}</div></td>
                  <td className="p-2">{CONTRACT_TYPES[c.type]}</td>
                  <td className="p-2 text-right tabular-nums whitespace-nowrap">{c.amount > 0 ? money(c.amount) : '—'}</td>
                  <td className="p-2 text-right tabular-nums whitespace-nowrap">{money(execution.done)}{execution.percent !== null && <div className="text-xs text-muted-foreground">{execution.percent.toLocaleString('ru-RU')}%</div>}</td>
                  <td className="p-2 whitespace-nowrap">{c.endDate ? isoToDots(c.endDate) : 'до исполнения'}</td>
                  <td className="p-2">
                    <Badge variant={STATUS_VARIANT[c.status]}>{CONTRACT_STATUSES[c.status]}</Badge>
                    {alerts.map(a => <div key={a.text} className={'mt-1 flex gap-1 text-xs ' + (a.level === 'danger' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400')}><AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />{a.text}</div>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageContainer>
  );
};

/** A prefilled new contract passed in navigation state, e.g. from the goszakup page. */
function draftFromState(state: unknown): Contract | null {
  const draft = state && typeof state === 'object' ? (state as { draft?: unknown }).draft : null;
  return draft && typeof draft === 'object' && typeof (draft as Contract).number === 'string' ? draft as Contract : null;
}

function NewOrExisting({ contract, contracts, company, draft, ...rest }: {
  contract: Contract | null; contracts: Contract[]; company: ContractRequisites; draft: Contract | null;
  operations: { sale: LinkedOperation[]; purchase: LinkedOperation[] };
  onSave: (c: Contract) => Promise<boolean>; onDelete: () => Promise<void>;
}) {
  const [initial] = useState(() => contract ?? (draft ? { ...draft, id: crypto.randomUUID() } : newContract({ company, existing: contracts })));
  return <ContractEditor contract={initial} isNew={!contract} company={company} {...rest} />;
}

export default Contracts;
