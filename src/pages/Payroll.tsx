import { useState } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import DashboardCard from '@/components/dashboard/DashboardCard';
import PayrollSummaryCards from '@/components/payroll/PayrollSummaryCards';
import PayrollHistoryTable from '@/components/payroll/PayrollHistoryTable';
import TaxCalculatorCard from '@/components/tax/TaxCalculatorCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { track, countOf } from '@/lib/analytics';
import { useCollection } from '@/hooks/useCollection';
import { MONTHS, recalculatePayrolls, parsePayrollPeriod, payrollOrder, payrollPeriod, type PayrollRecord, type EmployeeSalaryEntry } from '@/utils/payroll';
import { SUPPORTED_TAX_YEARS, defaultTaxYear, draftYearWarning } from '@/lib/taxYears';
import { downloadCsv, printTable } from '@/utils/exportData';
import { toast } from 'sonner';
import type { Employee } from './Employees';
import { nativeCheckboxClass, nativeSelectClass } from '@/components/ui/native-controls';
export type { PayrollRecord } from '@/utils/payroll';

const demoPayrolls = recalculatePayrolls([{id:'demo',period:'Январь 2026',employees:1,totalSalary:0,taxes:0,netPayout:0,status:'Ожидается',employeeEntries:[{id:'demo-employee',name:'Пример сотрудника',position:'Бухгалтер',grossSalary:350000,taxes:0,netSalary:0}]}]);
const columns = ['Сотрудник','Должность','Начислено, ₸','Удержания, ₸','К выплате, ₸'];
const exportRows = (record:PayrollRecord) => (record.employeeEntries??[]).map(e=>[e.name,e.position,e.grossSalary,e.taxes,e.netSalary]);
const periodDraftWarning = (period:string) => { try { return draftYearWarning(parsePayrollPeriod(period).year); } catch { return null; } };

export default function Payroll() {
  const [payrolls,savePayrolls,query]=useCollection<PayrollRecord>('payroll',demoPayrolls);
  const [employees,,employeeQuery]=useCollection<Employee>('employees');
  const [year,setYear]=useState(()=>defaultTaxYear());
  const [month,setMonth]=useState(()=>new Date().getFullYear()===defaultTaxYear()?new Date().getMonth():0);
  const [creating,setCreating]=useState(false);
  const [selected,setSelected]=useState<PayrollRecord|null>(null);
  const [entries,setEntries]=useState<EmployeeSalaryEntry[]>([]);
  const [busy,setBusy]=useState(false);
  const hasUnsavedEntries=Boolean(selected && (entries.length!==(selected.employeeEntries??[]).length || entries.some((entry,index)=>{
    const saved=selected.employeeEntries?.[index];
    return !saved || entry.id!==saved.id || entry.grossSalary!==saved.grossSalary
      || (entry.openingTaxableIncome??0)!==(saved.openingTaxableIncome??0)
      || (entry.applyBasicDeduction??true)!==(saved.applyBasicDeduction??true);
  })));
  const commit=async (update:(rows:PayrollRecord[])=>PayrollRecord[])=>{
    setBusy(true);
    try{return await savePayrolls(rows=>recalculatePayrolls(update(rows)));}
    finally{setBusy(false);}
  };
  const create=async()=>{
    if(!employees.length){toast.error('Сначала добавьте сотрудников');return;}
    const period=payrollPeriod(year,month);
    // Opening income and the deduction flag carry over within the same year only.
    const previous=payrolls.filter(p=>{try{const at=parsePayrollPeriod(p.period);return at.year===year&&at.month<month;}catch{return false;}})
      .sort((a,b)=>payrollOrder(b.period)-payrollOrder(a.period));
    const employeeEntries=employees.map(employee=>{
      const prior=previous.flatMap(p=>p.employeeEntries??[]).find(e=>e.id===employee.id);
      return {id:employee.id,name:employee.name,position:employee.position,grossSalary:employee.salary,taxes:0,netSalary:0,openingTaxableIncome:prior?.openingTaxableIncome??0,applyBasicDeduction:employee.basicDeduction??prior?.applyBasicDeduction??true};
    });
    if(await commit(rows=>[{id:crypto.randomUUID(),period,employeeEntries,employees:0,totalSalary:0,taxes:0,netPayout:0,status:'Ожидается'},...rows])){
      track('payroll_created',{employees:countOf(employees.length),total:countOf(payrolls.length+1)});setCreating(false);toast.success('Ведомость сохранена');
    }
  };
  const view=(record:PayrollRecord)=>{setSelected(record);setEntries((record.employeeEntries??[]).map(e=>({...e})));};
  const save=async()=>{
    if(!selected)return;
    if(!entries.length){toast.error('Добавьте хотя бы одного сотрудника');return;}
    if(await commit(rows=>rows.map(p=>p.id===selected.id?{...p,employeeEntries:entries}:p))){setSelected(null);toast.success('Ведомость сохранена');}
  };
  const setStatus=async(status:PayrollRecord['status'])=>{
    if(!selected)return;
    if(hasUnsavedEntries){toast.error('Сначала сохраните изменения начислений, затем измените статус ведомости.');return;}
    if(selected.status==='Выплачено'){
      if(status!=='Ожидается'){toast.error('Сначала переведите выплаченную ведомость в статус «Ожидается»');return;}
      setBusy(true);
      try{if(await savePayrolls(rows=>rows.map(p=>p.id===selected.id?{...p,status}:p))){setSelected(null);toast.success('Ведомость открыта для исправления. Сохраните начисления после проверки.');}}
      finally{setBusy(false);}
      return;
    }
    if(await commit(rows=>rows.map(p=>p.id===selected.id?{...p,status}:p))){setSelected(null);toast.success('Статус сохранён');}
  };
  const updateEntry=(id:string,patch:Partial<EmployeeSalaryEntry>)=>setEntries(rows=>rows.map(e=>e.id===id?{...e,...patch}:e));
  return <PageContainer>
    <div className="flex flex-wrap gap-3 justify-between mb-6"><h1 className="text-2xl font-semibold">Платёжные ведомости</h1><Button disabled={query.isLoading||employeeQuery.isLoading||!!query.error||!!employeeQuery.error} onClick={()=>setCreating(true)}>Создать ведомость</Button></div>
    <p className="text-sm text-muted-foreground mb-4">Стандартный расчёт зарплаты резидента за полный месяц по показателям года ведомости ({SUPPORTED_TAX_YEARS.join(', ')}). Доход для прогрессивного ИПН накапливается по сохранённым ведомостям в пределах календарного года. Начальный доход — облагаемый доход с начала года до первой ведомости в приложении; повторите его во всех ведомостях сотрудника за этот год. Льготные случаи требуют отдельного расчёта.</p>
    {query.isLoading?<p>Загрузка…</p>:query.error?<p role="alert">Не удалось загрузить ведомости. <Button onClick={()=>query.refetch()}>Повторить</Button></p>:<>
      <PayrollSummaryCards payrolls={payrolls}/>
      <DashboardCard title="История ведомостей"><PayrollHistoryTable payrolls={payrolls} onViewPayroll={view}/>{!payrolls.length&&<p>Пока нет ведомостей</p>}</DashboardCard>
    </>}
    <div className="mt-6"><TaxCalculatorCard/></div>
    <Dialog open={creating} onOpenChange={setCreating}><DialogContent><DialogHeader><DialogTitle>Новая ведомость</DialogTitle></DialogHeader><Label htmlFor="payroll-year">Год</Label><select id="payroll-year" className={nativeSelectClass} value={year} onChange={e=>setYear(Number(e.target.value))}>{SUPPORTED_TAX_YEARS.map(y=><option key={y} value={y}>{y}</option>)}</select><Label htmlFor="payroll-month">Месяц</Label><select id="payroll-month" className={nativeSelectClass} value={month} onChange={e=>setMonth(Number(e.target.value))}>{MONTHS.map((m,i)=><option key={m} value={i}>{m}</option>)}</select>{draftYearWarning(year)&&<p role="note" className="text-sm text-amber-700 dark:text-amber-400">{draftYearWarning(year)}</p>}<p>Будут включены сотрудники из справочника. Начисления можно изменить после создания.</p><Button disabled={busy} onClick={create}>{busy?'Сохранение…':'Создать'}</Button></DialogContent></Dialog>
    <Dialog open={!!selected} onOpenChange={open=>{if(!open)setSelected(null);}}><DialogContent className="max-w-5xl max-h-[90vh] overflow-auto"><DialogHeader><DialogTitle>Ведомость: {selected?.period}</DialogTitle></DialogHeader>
      {selected&&<><p>Статус: {selected.status}</p>{periodDraftWarning(selected.period)&&<p role="note" className="text-sm text-amber-700 dark:text-amber-400">{periodDraftWarning(selected.period)}</p>}<div className="flex gap-2 flex-wrap"><Button variant="outline" onClick={()=>downloadCsv({title:'Ведомость '+selected.period,headers:columns,rows:exportRows(selected)})}>CSV для Excel</Button><Button variant="outline" onClick={()=>printTable({title:'Ведомость '+selected.period,headers:columns,rows:exportRows(selected)})}>Печать / PDF</Button></div>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Сотрудник','Начислено, ₸','Начальный доход, ₸','Вычет 30 МРП','Удержания, ₸','К выплате, ₸'].map(h=><th className="p-2 text-left" key={h}>{h}</th>)}</tr></thead><tbody>{entries.map(e=><tr key={e.id} className="border-t"><td className="p-2">{e.name}</td><td><Input aria-label={'Начислено: '+e.name} type="number" min="0" step="0.01" disabled={selected.status==='Выплачено'} value={e.grossSalary} onChange={event=>updateEntry(e.id,{grossSalary:Number(event.target.value)})}/></td><td><Input aria-label={'Начальный доход: '+e.name} type="number" min="0" step="0.01" disabled={selected.status==='Выплачено'} value={e.openingTaxableIncome??0} onChange={event=>updateEntry(e.id,{openingTaxableIncome:Number(event.target.value)})}/></td><td className="p-2"><input aria-label={'Вычет: '+e.name} className={nativeCheckboxClass} type="checkbox" disabled={selected.status==='Выплачено'} checked={e.applyBasicDeduction??true} onChange={event=>updateEntry(e.id,{applyBasicDeduction:event.target.checked})}/></td><td className="p-2">{e.taxes.toLocaleString()}</td><td className="p-2">{e.netSalary.toLocaleString()}</td></tr>)}</tbody></table></div>
      <p className="text-sm text-muted-foreground">Удержания и суммы к выплате пересчитываются при сохранении. Экспорт использует сохранённые данные.</p>
      {hasUnsavedEntries&&<p role="status" className="text-sm">Есть несохранённые изменения. Сначала сохраните начисления, затем измените статус ведомости.</p>}
      <div className="flex flex-wrap gap-2">{selected.status!=='Выплачено'&&<Button disabled={busy} onClick={save}>Сохранить начисления</Button>}{(['Ожидается','Выплачено','Отменено'] as const).filter(s=>s!==selected.status).map(status=><Button key={status} disabled={busy||hasUnsavedEntries} variant="outline" onClick={()=>setStatus(status)}>{status}</Button>)}</div></>}
    </DialogContent></Dialog>
  </PageContainer>;
}
