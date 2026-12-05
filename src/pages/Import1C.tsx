import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileSpreadsheet, Upload } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { nativeSelectClass } from '@/components/ui/native-controls';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { useCollection } from '@/hooks/useCollection';
import { supabase } from '@/integrations/supabase/client';
import { errorMessage } from '@/lib/errors';
import { countOf, track, trackFailure, trackRecord, yesNo } from '@/lib/analytics';
import type { Employee } from '@/pages/Employees';
import type { InventoryItem } from '@/pages/Inventory';
import { readXlsx, type Cell } from '@/utils/import1c/xlsx';
import DumpImport from '@/components/import1c/DumpImport';
import {
  autoMap, FIELDS, findHeader, KIND_TITLES, nameKey, planImport, summarize,
  type ClientRecord, type EmployeeRecord, type ImportKind, type InventoryRecord, type Mapping, type RowAction, clientKeys } from '@/utils/import1c/excel';

const HOW_TO: Record<ImportKind, string[]> = {
  clients: [
    'В 1С откройте список контрагентов.',
    'Нажмите «Ещё → Вывести список…» (в 1С 2.0: «Действия → Вывести список…»). Оставьте колонки с наименованием и БИН/ИИН, по желанию добавьте вид (юр./физ. лицо), телефон, email и адрес.',
    'Сохраните получившуюся таблицу через «Файл → Сохранить как» в формате «Лист Excel 2007 (*.xlsx)».',
  ],
  inventory: [
    'Сформируйте в 1С отчёт с остатками товаров на дату перехода, где есть номенклатура, количество и цена или сумма.',
    'Можно и список номенклатуры через «Ещё → Вывести список…», если в нём есть цена.',
    'Сохраните его через «Файл → Сохранить как» в формате «Лист Excel 2007 (*.xlsx)». Товары с тем же кодом, что уже есть в Suzu, получат новый остаток и цену.',
  ],
  employees: [
    'В 1С откройте список сотрудников.',
    'Нажмите «Ещё → Вывести список…» (в 1С 2.0: «Действия → Вывести список…»). Нужны ФИО и дата приёма, по желанию должность, оклад и вид занятости.',
    'Сохраните таблицу через «Файл → Сохранить как» в формате «Лист Excel 2007 (*.xlsx)». Уволенные сотрудники пропускаются, если есть колонка с датой увольнения.',
  ],
};

const ACTION_LABEL: Record<RowAction, string> = { add: 'Добавить', update: 'Обновить', skip: 'Пропуск', error: 'Ошибка' };
const ACTION_VARIANT: Record<RowAction, 'default' | 'secondary' | 'outline' | 'destructive'> = { add: 'default', update: 'secondary', skip: 'outline', error: 'destructive' };
const PREVIEW_ROWS = 200;
const CHUNK = 200;

const columnLetter = (index: number) => { let s = ''; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const columnTitle = (header: Cell[], index: number) => `${columnLetter(index)}: ${header[index] ?? '(без названия)'}`;

const Import1C = () => {
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'excel' | 'dump'>('excel');
  const [kind, setKind] = useState<ImportKind>('clients');
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<Cell[][] | null>(null);
  const [headerIndex, setHeaderIndex] = useState(-1);
  const [mapping, setMapping] = useState<Mapping>({});
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const [inventory, saveInventory, inventoryQuery] = useCollection<InventoryItem>('inventory');
  const [employees, saveEmployees, employeesQuery] = useCollection<Employee>('employees');
  const clientsQuery = useQuery({
    queryKey: ['import-client-bins', user?.id],
    enabled: Boolean(user) && !isDemo && kind === 'clients',
    queryFn: async () => {
      const { data, error } = await supabase.from('clients').select('bin_iin, name, country').eq('user_id', user!.id);
      if (error) throw error;
      return clientKeys(data ?? []);
    },
  });

  const reset = (next: ImportKind = kind) => { setKind(next); setRows(null); setFileName(''); setHeaderIndex(-1); setMapping({}); setDone(null); if (input.current) input.current.value = ''; };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setReading(true); setDone(null);
    try {
      const data = await readXlsx(file);
      const header = findHeader(data, kind);
      setRows(data); setFileName(file.name); setHeaderIndex(header);
      setMapping(header >= 0 ? autoMap(data[header], kind) : Object.fromEntries(FIELDS[kind].map(f => [f.key, null])));
      if (header < 0) toast.error('Не нашли строку с названиями колонок. Укажите её ниже вручную');
    } catch (error) {
      toast.error(errorMessage(error)); setRows(null); setFileName('');
    } finally { setReading(false); }
  };

  const ready = kind === 'clients' ? clientsQuery.isSuccess || isDemo : kind === 'inventory' ? inventoryQuery.isSuccess : employeesQuery.isSuccess;
  const plan = useMemo(() => {
    if (!rows || headerIndex < 0 || FIELDS[kind].some(f => f.required && mapping[f.key] == null)) return null;
    return planImport(kind, rows, headerIndex, mapping, {
      clientBins: clientsQuery.data ?? new Set(),
      inventory: inventory as InventoryRecord[],
      employeeNames: new Set(employees.map(e => nameKey(e.name))),
    });
  }, [rows, headerIndex, mapping, kind, clientsQuery.data, inventory, employees]);
  const counts = plan ? summarize(plan) : null;
  const header = rows && headerIndex >= 0 ? rows[headerIndex] : [];
  const columnCount = rows ? Math.max(0, ...rows.slice(0, 60).map(r => r.length)) : 0;

  const apply = async () => {
    if (!plan || !user || saving) return;
    if (isDemo) { toast.info('В демо-режиме изменения не сохраняются'); return; }
    const records = plan.filter(p => p.action === 'add' || p.action === 'update');
    if (!records.length) return;
    setSaving(true);
    try {
      if (kind === 'clients') {
        const all = records.map(p => ({ ...(p.record as ClientRecord), user_id: user.id }));
        let added = 0;
        try {
          for (let i = 0; i < all.length; i += CHUNK) {
            const { error } = await supabase.from('clients').insert(all.slice(i, i + CHUNK));
            if (error) throw error;
            added += Math.min(CHUNK, all.length - i);
          }
        } finally {
          void queryClient.invalidateQueries({ queryKey: ['import-client-bins', user.id] });
          trackRecord('clients', 'created', added);
          if (added) setDone(`Добавлено контрагентов: ${added}`);
        }
      } else if (kind === 'inventory') {
        const byId = new Map(records.map(p => [(p.record as InventoryRecord).id, p.record as InventoryItem]));
        const ok = await saveInventory(current => [...current.map(item => byId.get(item.id) ?? item), ...[...byId.values()].filter(item => !current.some(c => c.id === item.id))]);
        if (!ok) return;
        setDone(`Номенклатура: добавлено ${counts!.add}, обновлено ${counts!.update}`);
      } else {
        const ok = await saveEmployees(current => [...current, ...records.map(p => p.record as EmployeeRecord)]);
        if (!ok) return;
        setDone(`Добавлено сотрудников: ${records.length}`);
      }
      track('import_completed', { kind, count: countOf(records.length), with_errors: yesNo(counts!.error) });
      toast.success('Данные перенесены');
      setRows(null); setFileName(''); if (input.current) input.current.value = '';
    } catch (error) {
      trackFailure(error, 'import');
      toast.error(`Перенос прерван: ${errorMessage(error)}`);
    } finally { setSaving(false); }
  };

  const target = kind === 'clients' ? '/clients' : kind === 'inventory' ? '/inventory' : '/employees';

  return (
    <PageContainer>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Перенос из 1С</h1>
          <p className="mt-1 text-muted-foreground">Загрузите таблицы, сохранённые из 1С в Excel (любая версия 1С), или архив данных «Бухгалтерии для Казахстана» 3.0.</p>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Способ переноса">
          <Button role="tab" aria-selected={mode === 'excel'} variant={mode === 'excel' ? 'default' : 'outline'} onClick={() => setMode('excel')}>Таблицы Excel</Button>
          <Button role="tab" aria-selected={mode === 'dump'} variant={mode === 'dump' ? 'default' : 'outline'} onClick={() => setMode('dump')}>Архив 1С 3.0 (data_dump.zip)</Button>
        </div>

        {mode === 'dump' ? <DumpImport /> : <>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Что переносим">
          {(Object.keys(KIND_TITLES) as ImportKind[]).map(k => (
            <Button key={k} role="tab" aria-selected={kind === k} variant={kind === k ? 'default' : 'outline'} onClick={() => reset(k)}>{KIND_TITLES[k]}</Button>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{KIND_TITLES[kind]}: как выгрузить из 1С</CardTitle>
            <CardDescription>Файл читается в вашем браузере. На сервер попадают только записи, которые вы подтвердите.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ol className="list-decimal space-y-1 pl-5">{HOW_TO[kind].map(step => <li key={step}>{step}</li>)}</ol>
            <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={e => void choose(e.target.files?.[0])} />
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => input.current?.click()} disabled={reading || saving}><Upload className="h-4 w-4" />{reading ? 'Читаем файл…' : 'Выбрать файл .xlsx'}</Button>
              {fileName && <span className="flex items-center gap-2 text-sm text-muted-foreground"><FileSpreadsheet className="h-4 w-4" />{fileName}</span>}
            </div>
            {done && <p role="status" className="rounded-md bg-green-50 p-3 text-green-900">{done}. <Link className="underline" to={target}>Открыть раздел</Link></p>}
          </CardContent>
        </Card>

        {rows && (
          <Card>
            <CardHeader>
              <CardTitle>Колонки</CardTitle>
              <CardDescription>Мы сопоставили колонки по названиям. Проверьте и при необходимости поправьте.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span className="font-medium">Строка с названиями колонок</span>
                <select className={nativeSelectClass} value={headerIndex} onChange={e => { const i = Number(e.target.value); setHeaderIndex(i); setMapping(i >= 0 ? autoMap(rows[i], kind) : {}); }}>
                  <option value={-1}>Не выбрана</option>
                  {rows.slice(0, 40).map((r, i) => r.some(c => c !== null) && <option key={i} value={i}>{`Строка ${i + 1}: ${r.filter(c => c !== null).slice(0, 4).join(' | ')}`.slice(0, 90)}</option>)}
                </select>
              </label>
              {headerIndex >= 0 && FIELDS[kind].map(field => (
                <label key={field.key} className="space-y-1 text-sm">
                  <span className="font-medium">{field.label}{field.required && <span className="text-destructive"> *</span>}</span>
                  <select className={nativeSelectClass} value={mapping[field.key] ?? -1} onChange={e => setMapping(m => ({ ...m, [field.key]: Number(e.target.value) < 0 ? null : Number(e.target.value) }))}>
                    <option value={-1}>Нет в файле</option>
                    {Array.from({ length: columnCount }, (_, i) => <option key={i} value={i}>{columnTitle(header, i)}</option>)}
                  </select>
                </label>
              ))}
            </CardContent>
          </Card>
        )}

        {rows && headerIndex >= 0 && !plan && <p className="text-muted-foreground">Выберите колонки, отмеченные звёздочкой.</p>}
        {plan && !ready && <p role="status" className="text-muted-foreground">Загружаем уже имеющиеся данные, чтобы не создать повторы…</p>}
        {plan && ready && counts && (
          <Card>
            <CardHeader>
              <CardTitle>Проверка перед переносом</CardTitle>
              <CardDescription>
                Будет добавлено: {counts.add}{kind === 'inventory' && `, обновлено: ${counts.update}`}. Пропущено: {counts.skip}. С ошибками: {counts.error}.
                {counts.error > 0 && ' Строки с ошибками не переносятся: исправьте их в 1С или в файле и загрузите файл заново.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="max-h-[28rem] overflow-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted text-left"><tr><th className="p-2">Строка</th><th className="p-2">Наименование</th><th className="p-2">Действие</th><th className="hidden p-2 sm:table-cell">Пояснение</th></tr></thead>
                  <tbody>
                    {[...plan].sort((a, b) => Number(b.action === 'error') - Number(a.action === 'error')).slice(0, PREVIEW_ROWS).map(p => (
                      <tr key={p.row} className="border-t"><td className="p-2 tabular-nums">{p.row}</td><td className="p-2">{p.name || '—'}{p.message && <div className="text-xs text-muted-foreground sm:hidden">{p.message}</div>}</td><td className="p-2"><Badge variant={ACTION_VARIANT[p.action]}>{ACTION_LABEL[p.action]}</Badge></td><td className="hidden p-2 text-muted-foreground sm:table-cell">{p.message}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plan.length > PREVIEW_ROWS && <p className="text-sm text-muted-foreground">Показаны первые {PREVIEW_ROWS} строк из {plan.length}, сначала строки с ошибками.</p>}
              <Button onClick={() => void apply()} disabled={saving || counts.add + counts.update === 0}>
                {saving ? 'Переносим…' : `Перенести ${counts.add + counts.update}`}
              </Button>
            </CardContent>
          </Card>
        )}
        </>}
      </div>
    </PageContainer>
  );
};

export default Import1C;
