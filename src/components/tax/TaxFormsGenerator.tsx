import {useState} from 'react';
import {Card,CardContent,CardHeader,CardTitle} from '@/components/ui/card';
import {Input} from '@/components/ui/input';
import {Button} from '@/components/ui/button';
import {Label} from '@/components/ui/label';
import {useTaxCalculations} from '@/hooks/useTaxCalculations';
import {downloadCsv,printTable} from '@/utils/exportData';
export default function TaxFormsGenerator(){
 const {taxCalculations}=useTaxCalculations();const [period,setPeriod]=useState('');
 const rows=taxCalculations.filter(row=>!period||row.calculation_period.startsWith(period));
 const table={title:'Расчёты зарплатных налогов '+(period||'за все периоды'),headers:['Период','Начислено','ОПВ','ИПН','ВОСМС','СН','СО','К выплате'],rows:rows.map(row=>[row.calculation_period,row.grossSalary,row.pensionContribution,row.incomeTax,row.osmsContribution,row.socialTax,row.socialContributions,row.netSalary])};
 return <Card><CardHeader><CardTitle>Выгрузка налоговых расчётов</CardTitle></CardHeader><CardContent className="space-y-4"><p>Выгружаются сохранённые расчёты. Это рабочий реестр для сверки; декларации 100.00, 300.00 и 910.00 в формате кабинета налогоплательщика здесь не формируются.</p><Label htmlFor="export-period">Месяц (необязательно)</Label><Input id="export-period" type="month" value={period} onChange={e=>setPeriod(e.target.value)}/><p>Записей: {rows.length}</p><Button disabled={!rows.length} onClick={()=>downloadCsv(table)}>CSV для Excel</Button><Button disabled={!rows.length} variant="outline" onClick={()=>printTable(table)}>Печать / PDF</Button></CardContent></Card>;
}
