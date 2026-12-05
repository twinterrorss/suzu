// Transfer from a 1C «Бухгалтерия для Казахстана» 3.0 archive (data_dump.zip): the archive is read in
// the browser (src/utils/import1c/dump.ts), the user picks an organization and sections, checks the
// rows and saves. Contracts are saved first, so sales and purchases can refer to them, and employees
// before payroll. What has no place in Suzu is listed at the end, so nothing disappears unnoticed.
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Archive, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { nativeSelectClass } from '@/components/ui/native-controls';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { useCollection } from '@/hooks/useCollection';
import { supabase } from '@/integrations/supabase/client';
import { invoiceKey } from '@/lib/queryKeys';
import { errorMessage } from '@/lib/errors';
import { countOf, track, trackFailure, trackRecord, yesNo } from '@/lib/analytics';
import { readDump, type DumpData } from '@/utils/import1c/dump';
import {
  DUMP_SECTIONS, headOrganizations, organizationGroup, planDump,
  type AttorneyRecord, type DumpContract, type DumpEmployee, type DumpInventory, type DumpPayroll, type DumpPlan, type DumpSection,
  type ExpenseRecord, type SaleRecord, type TransactionRecord,
} from '@/utils/import1c/dumpPlan';
import { summarize, type PlannedRow, type RowAction, clientKeys } from '@/utils/import1c/excel';

const ACTION_LABEL: Record<RowAction, string> = { add: 'Добавить', update: 'Обновить', skip: 'Пропуск', error: 'Ошибка' };
const ACTION_VARIANT: Record<RowAction, 'default' | 'secondary' | 'outline' | 'destructive'> = { add: 'default', update: 'secondary', skip: 'outline', error: 'destructive' };
const SECTIONS = Object.keys(DUMP_SECTIONS) as DumpSection[];
const TARGET: Record<DumpSection, string> = {
  clients: '/clients', inventory: '/inventory', employees: '/employees', contracts: '/contracts', debts: '/sales', sales: '/sales', expenses: '/expenses',
  transactions: '/transactions', payroll: '/payroll', attorneys: '/power-of-attorney', invoices: '/invoices',
};
const money = (n: number) => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dots = (iso: string) => iso.split('-').reverse().join('.');
const PREVIEW_ROWS = 200;
const CHUNK = 200;

const DumpImport = () => {
  const { user, profile } = useAuth();
  const { isDemo } = useDemoMode();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<DumpData | null>(null);
  const [fileName, setFileName] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number; stage: string } | null>(null);
  const [organization, setOrganization] = useState('');
  const [start, setStart] = useState('');
  const [selected, setSelected] = useState<Set<DumpSection>>(new Set(SECTIONS));
  const [view, setView] = useState<DumpSection>('clients');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string[]>([]);

  const [inventory, saveInventory, inventoryQuery] = useCollection<DumpInventory>('inventory');
  const [employees, saveEmployees, employeesQuery] = useCollection<DumpEmployee>('employees');
  const [contracts, saveContracts, contractsQuery] = useCollection<DumpContract>('contracts');
  const [sales, saveSales, salesQuery] = useCollection<SaleRecord>('sales');
  const [expenses, saveExpenses, expensesQuery] = useCollection<ExpenseRecord>('expenses');
  const [transactions, saveTransactions, transactionsQuery] = useCollection<TransactionRecord>('transactions');
  const [payroll, savePayroll, payrollQuery] = useCollection<DumpPayroll>('payroll');
  const [attorneys, saveAttorneys, attorneysQuery] = useCollection<AttorneyRecord>('powers_of_attorney');
  const clientsQuery = useQuery({
    queryKey: ['import-client-bins', user?.id],
    enabled: Boolean(user) && !isDemo && Boolean(data),
    queryFn: async () => {
      const { data: rows, error } = await supabase.from('clients').select('bin_iin, name, country').eq('user_id', user!.id);
      if (error) throw error;
      return clientKeys(rows ?? []);
    },
  });
  const invoicesQuery = useQuery({
    queryKey: ['import-invoices', user?.id],
    enabled: Boolean(user) && !isDemo && Boolean(data),
    queryFn: async () => {
      const { data: rows, error } = await supabase.from('invoices').select('number, client, source1c').eq('user_id', user!.id);
      if (error) throw error;
      return rows ?? [];
    },
  });
  const ready = ((clientsQuery.isSuccess && invoicesQuery.isSuccess) || isDemo)
    && [inventoryQuery, employeesQuery, contractsQuery, salesQuery, expensesQuery, transactionsQuery, payrollQuery, attorneysQuery].every(q => q.isSuccess);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setData(null); setDone([]); setFileName(file.name); setProgress({ done: 0, total: 1, stage: 'Открываем архив' });
    try {
      const result = await readDump(file, (doneBytes, total, stage) => setProgress({ done: doneBytes, total, stage }));
      const heads = headOrganizations(result);
      const own = heads.find(o => o.binIin && o.binIin === profile?.bin_iin) ?? heads[0];
      setOrganization(own?.ref ?? '');
      // 1 January of the year of the last entries: all sales and payroll of that year come over for the annual declarations.
      setStart(`${(result.lastEntry ?? new Date().toISOString()).slice(0, 4)}-01-01`);
      setData(result);
    } catch (error) {
      trackFailure(error, 'import');
      toast.error(errorMessage(error)); setFileName('');
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  };

  const plan: DumpPlan | null = useMemo(() => {
    if (!data || !organization || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
    return planDump(data, {
      clientBins: clientsQuery.data ?? new Set(), inventory, employees, contracts, sales, expenses,
      transactions, payroll, attorneys, invoices: invoicesQuery.data ?? [],
    }, { organization, start, company: profile ?? {} });
  }, [data, organization, start, clientsQuery.data, invoicesQuery.data, inventory, employees, contracts, sales, expenses, transactions, payroll, attorneys, profile]);

  const heads = data ? headOrganizations(data) : [];
  const group = data && organization ? data.organizations.filter(o => organizationGroup(data, organization).has(o.ref)) : [];
  const chosen = heads.find(o => o.ref === organization);
  const counts = plan ? Object.fromEntries(SECTIONS.map(s => [s, summarize(plan[s] as PlannedRow<unknown>[])])) as Record<DumpSection, ReturnType<typeof summarize>> : null;
  const toSave = counts ? SECTIONS.filter(s => selected.has(s)).reduce((n, s) => n + counts[s].add + counts[s].update, 0) : 0;

  const apply = async () => {
    if (!plan || !user || saving) return;
    if (isDemo) { toast.info('В демо-режиме изменения не сохраняются'); return; }
    setSaving(true);
    const report: string[] = [];
    const records = <T,>(rows: PlannedRow<T>[]) => rows.filter(p => (p.action === 'add' || p.action === 'update') && p.record).map(p => p.record!);
    try {
      const contractRows = selected.has('contracts') ? records(plan.contracts) : [];
      if (contractRows.length) {
        if (!await saveContracts(current => [...current, ...contractRows])) throw new Error('договоры не сохранены');
        report.push(`договоров: ${contractRows.length}`);
      }
      // Without the contracts, sales and purchases are saved without links to them.
      const unlink = <T extends { contractId?: string }>(row: T): T => {
        if (!row.contractId || contractRows.some(c => c.id === row.contractId) || contracts.some(c => c.id === row.contractId)) return row;
        const { contractId: _dropped, ...rest } = row; void _dropped; return rest as T;
      };
      if (selected.has('clients')) {
        const all = records(plan.clients).map(c => ({ ...c, user_id: user.id }));
        let added = 0;
        try {
          for (let i = 0; i < all.length; i += CHUNK) {
            const { error } = await supabase.from('clients').insert(all.slice(i, i + CHUNK));
            if (error) throw error;
            added += Math.min(CHUNK, all.length - i);
          }
        } finally {
          void queryClient.invalidateQueries({ queryKey: ['import-client-bins', user.id] });
          if (added) { trackRecord('clients', 'created', added); report.push(`контрагентов: ${added}`); }
        }
      }
      const inventoryRows = selected.has('inventory') ? records(plan.inventory) : [];
      if (inventoryRows.length) {
        const byId = new Map(inventoryRows.map(r => [r.id, r]));
        if (!await saveInventory(current => [...current.map(item => byId.get(item.id) ?? item), ...inventoryRows.filter(r => !current.some(c => c.id === r.id))])) throw new Error('остатки не сохранены');
        report.push(`позиций номенклатуры: ${inventoryRows.length}`);
      }
      const employeeRows = selected.has('employees') ? records(plan.employees) : [];
      if (employeeRows.length) {
        if (!await saveEmployees(current => [...current, ...employeeRows])) throw new Error('сотрудники не сохранены');
        report.push(`сотрудников: ${employeeRows.length}`);
      }
      // Opening debts are saved with the sales and expenses, in one write per collection.
      const debts = selected.has('debts') ? records(plan.debts) : [];
      const debtSales = debts.flatMap(d => d.collection === 'sales' ? [d.record] : []).map(unlink);
      const debtExpenses = debts.flatMap(d => d.collection === 'expenses' ? [d.record] : []).map(unlink);
      const saleRows = selected.has('sales') ? records(plan.sales).map(unlink) : [];
      if (saleRows.length || debtSales.length) {
        if (!await saveSales(current => [...current, ...debtSales, ...saleRows])) throw new Error('продажи не сохранены');
        if (debtSales.length) report.push(`долгов покупателей: ${debtSales.length}`);
        if (saleRows.length) report.push(`продаж: ${saleRows.length}`);
      }
      const expenseRows = selected.has('expenses') ? records(plan.expenses).map(unlink) : [];
      if (expenseRows.length || debtExpenses.length) {
        if (!await saveExpenses(current => [...current, ...debtExpenses, ...expenseRows])) throw new Error('расходы не сохранены');
        if (debtExpenses.length) report.push(`долгов поставщикам: ${debtExpenses.length}`);
        if (expenseRows.length) report.push(`расходов: ${expenseRows.length}`);
      }
      const transactionRows = selected.has('transactions') ? records(plan.transactions) : [];
      if (transactionRows.length) {
        if (!await saveTransactions(current => [...current, ...transactionRows])) throw new Error('операции по банку и кассе не сохранены');
        report.push(`операций по банку и кассе: ${transactionRows.length}`);
      }
      const payrollRows = selected.has('payroll') ? records(plan.payroll) : [];
      if (payrollRows.length) {
        if (!await savePayroll(current => [...current, ...payrollRows])) throw new Error('ведомости не сохранены');
        report.push(`ведомостей: ${payrollRows.length}`);
      }
      const attorneyRows = selected.has('attorneys') ? records(plan.attorneys) : [];
      if (attorneyRows.length) {
        if (!await saveAttorneys(current => [...attorneyRows, ...current])) throw new Error('доверенности не сохранены');
        report.push(`доверенностей: ${attorneyRows.length}`);
      }
      const invoiceRows = selected.has('invoices') ? records(plan.invoices).map(i => ({ ...i, user_id: user.id })) : [];
      if (invoiceRows.length) {
        try {
          const { error } = await supabase.from('invoices').insert(invoiceRows);
          if (error) throw error;
        } finally {
          void queryClient.invalidateQueries({ queryKey: ['import-invoices', user.id] });
          void queryClient.invalidateQueries({ queryKey: invoiceKey(user.id, false) });
        }
        trackRecord('invoices', 'created', invoiceRows.length);
        report.push(`счетов на оплату: ${invoiceRows.length}`);
      }
      track('import_completed', { kind: 'dump', count: countOf(toSave), with_errors: yesNo(counts ? SECTIONS.some(s => selected.has(s) && counts[s].error) : false) });
      toast.success('Данные перенесены');
    } catch (error) {
      trackFailure(error, 'import');
      toast.error(`Перенос прерван: ${errorMessage(error)}. Уже сохранённое не пропадёт: загрузите архив ещё раз — перенесённое будет пропущено.`);
    } finally {
      setDone(report);
      setSaving(false);
    }
  };

  const rows = plan ? (plan[view] as PlannedRow<unknown>[]) : [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Архив 1С: как выгрузить</CardTitle>
          <CardDescription>Для «Бухгалтерии для Казахстана» редакции 3.0. Архив читается в вашем браузере и на сервер не загружается; сохраняются только записи, которые вы подтвердите.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5">
            <li>В 1С откройте «Администрирование → Выгрузить данные для перехода в сервис».</li>
            <li>Сохраните файл data_dump.zip. Если база большая, выгрузка может занять несколько минут.</li>
            <li>Выберите этот файл здесь. Затем выберите организацию и проверьте, что будет перенесено.</li>
          </ol>
          <p className="text-sm text-muted-foreground">Для 1С редакции 2.0 используйте вкладку «Таблицы Excel».</p>
          <input ref={input} type="file" accept=".zip,application/zip" className="hidden" onChange={e => void choose(e.target.files?.[0])} />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => input.current?.click()} disabled={Boolean(progress) || saving}><Upload className="h-4 w-4" />{progress ? 'Читаем архив…' : 'Выбрать data_dump.zip'}</Button>
            {fileName && <span className="flex items-center gap-2 text-sm text-muted-foreground"><Archive className="h-4 w-4" />{fileName}</span>}
          </div>
          {progress && (
            <div className="space-y-1" role="status">
              <Progress value={progress.total ? Math.round(progress.done / progress.total * 100) : 0} aria-label="Чтение архива" />
              <p className="text-sm text-muted-foreground">{progress.stage}: {progress.total ? Math.round(progress.done / progress.total * 100) : 0}%</p>
            </div>
          )}
          {done.length > 0 && (
            <p role="status" className="rounded-md bg-green-50 p-3 text-green-900">
              Перенесено {done.join(', ')}. Откройте разделы: {SECTIONS.filter(s => selected.has(s)).map((s, i) => <span key={s}>{i > 0 && ', '}<Link className="underline" to={TARGET[s]}>{DUMP_SECTIONS[s].toLowerCase()}</Link></span>)}.
            </p>
          )}
        </CardContent>
      </Card>

      {data && (
        <Card>
          <CardHeader>
            <CardTitle>Что переносим</CardTitle>
            <CardDescription>{`Выгрузка 1С ${data.version}${data.lastEntry ? `, проводки по ${data.lastEntry.split('-').reverse().join('.')}` : ''}.`}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Организация</span>
                <select className={nativeSelectClass} value={organization} onChange={e => setOrganization(e.target.value)}>
                  {heads.map(o => <option key={o.ref} value={o.ref}>{`${o.name}${o.binIin ? ` (${o.binIin})` : ''}`}</option>)}
                </select>
                {group.length > 1 && <span className="block text-muted-foreground">Вместе с филиалами: {group.filter(o => o.ref !== organization).map(o => o.name).join(', ')}.</span>}
                {chosen && profile?.bin_iin && chosen.binIin && chosen.binIin !== profile.bin_iin && <span className="block text-destructive">БИН/ИИН организации в 1С не совпадает с реквизитами вашей компании в Suzu.</span>}
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-medium">Начало учёта в Suzu</span>
                <input type="date" className={nativeSelectClass} value={start} onChange={e => setStart(e.target.value)} />
                <span className="block text-muted-foreground">Деньги и долги контрагентов переносятся остатками на начало этого дня, документы — с этой даты. Обычно это 1 января: тогда в Suzu будут все продажи и зарплата года для годовых деклараций.</span>
                {plan?.stockDay && <span className="block text-muted-foreground">{`Остатки товаров — на ${dots(plan.stockDay)}, дату последних проводок в 1С: в Suzu хранится текущий остаток. Счета 1310, 1320, 1330 и 1350.`}</span>}
              </label>
            </div>
            {!ready && <p role="status" className="text-muted-foreground">Загружаем уже имеющиеся данные, чтобы не создать повторы…</p>}
            {plan && counts && ready && (
              <>
                <fieldset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <legend className="mb-2 text-sm font-medium">Разделы</legend>
                  {SECTIONS.map(s => (
                    <label key={s} className="flex items-start gap-2 text-sm">
                      <Checkbox checked={selected.has(s)} onCheckedChange={v => setSelected(prev => { const next = new Set(prev); if (v) next.add(s); else next.delete(s); return next; })} />
                      <span>{DUMP_SECTIONS[s]}: <span className="text-muted-foreground">{counts[s].add + counts[s].update} к переносу{counts[s].skip ? `, пропуск ${counts[s].skip}` : ''}{counts[s].error ? `, ошибок ${counts[s].error}` : ''}</span></span>
                    </label>
                  ))}
                </fieldset>
                {plan.previousStart !== null && (
                  <p role="alert" className="text-sm text-destructive">
                    {plan.previousStart ? `Остатки денег и долгов уже перенесены на ${dots(plan.previousStart)}. Чтобы они не задвоились, выберите ту же дату начала учёта.` : 'Остатки кассы и банка уже перенесены прежней версией переноса, без даты. Удалите записи «Начальный остаток» в «Транзакциях», чтобы перенести остатки на новую дату.'}
                    {plan.previousStart && <Button variant="link" className="h-auto p-0 pl-1" onClick={() => setStart(plan.previousStart!)}>{`Выбрать ${dots(plan.previousStart)}`}</Button>}
                  </p>
                )}
                {selected.has('debts') && counts.debts.add > 0 && <p className="text-sm text-muted-foreground">Долги на начало учёта переносятся неоплаченными продажами и расходами с пометкой «Долг на начало». В налоги, декларации и отчёты о доходах они не попадают: это доходы и расходы прошлых периодов. Авансы показаны в списке, но не переносятся.</p>}
                {selected.has('sales') && !selected.has('contracts') && counts.contracts.add > 0 && <p className="text-sm text-muted-foreground">Без договоров продажи и расходы будут перенесены без привязки к договорам.</p>}
                <p className="text-sm text-muted-foreground">Статус оплаты продаж и расходов определён по взаиморасчётам в 1С (счета 1210 и 3310). Строки с ошибками не переносятся.</p>
                {plan.money && selected.has('transactions') && (
                  <p className="text-sm text-muted-foreground">
                    {`Операции по банку и кассе берутся из проводок по счетам 1010, 1030 и 1040 в тенге. На ${dots(plan.money.day)} в 1С: касса ${money(plan.money.cash)} ₸, банк ${money(plan.money.bank)} ₸ — столько же покажет Suzu`}
                    {transactions.length ? ', если не считать операций, которые уже были в Suzu.' : '.'}
                  </p>
                )}

                <div className="flex flex-wrap gap-2" role="tablist" aria-label="Проверка по разделам">
                  {SECTIONS.map(s => <Button key={s} size="sm" role="tab" aria-selected={view === s} variant={view === s ? 'default' : 'outline'} onClick={() => setView(s)}>{DUMP_SECTIONS[s]}</Button>)}
                </div>
                <div className="max-h-[28rem] overflow-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted text-left"><tr><th className="p-2">№</th><th className="p-2">Наименование</th><th className="p-2">Действие</th><th className="hidden p-2 sm:table-cell">Пояснение</th></tr></thead>
                    <tbody>
                      {[...rows].sort((a, b) => Number(b.action === 'error') - Number(a.action === 'error')).slice(0, PREVIEW_ROWS).map(p => (
                        <tr key={p.row} className="border-t"><td className="p-2 tabular-nums">{p.row}</td><td className="p-2">{p.name || '—'}{p.message && <div className="text-xs text-muted-foreground sm:hidden">{p.message}</div>}</td><td className="p-2"><Badge variant={ACTION_VARIANT[p.action]}>{ACTION_LABEL[p.action]}</Badge></td><td className="hidden p-2 text-muted-foreground sm:table-cell">{p.message}</td></tr>
                      ))}
                      {!rows.length && <tr><td colSpan={4} className="p-4 text-center text-muted-foreground">В этом разделе нечего переносить</td></tr>}
                    </tbody>
                  </table>
                </div>
                {rows.length > PREVIEW_ROWS && <p className="text-sm text-muted-foreground">Показаны первые {PREVIEW_ROWS} строк из {rows.length}, сначала строки с ошибками.</p>}
                <Button onClick={() => void apply()} disabled={saving || toSave === 0}>{saving ? 'Переносим…' : `Перенести ${toSave}`}</Button>
                {plan.notTransferred.length > 0 && (
                  <section aria-labelledby="not-transferred" className="space-y-2 border-t pt-4">
                    <h3 id="not-transferred" className="font-medium">Остаётся в 1С</h3>
                    <ul className="space-y-1 text-sm">
                      {plan.notTransferred.map(n => <li key={n.label}><span className="font-medium">{n.label}</span> ({n.count}): <span className="text-muted-foreground">{n.reason}</span></li>)}
                    </ul>
                  </section>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default DumpImport;
