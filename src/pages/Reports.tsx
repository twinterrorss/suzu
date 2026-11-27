import {useState} from 'react';
import PageContainer from '@/components/layout/PageContainer';
import DashboardCard from '@/components/dashboard/DashboardCard';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Button} from '@/components/ui/button';
import {useLedger} from '@/hooks/useLedger';
import {withinDates} from '@/utils/dates';
import {downloadCsv,printTable} from '@/utils/exportData';
import { nativeSelectClass } from '@/components/ui/native-controls';
export default function Reports(){
 const {sales,expenses,transactions,loading,error}=useLedger();const [from,setFrom]=useState('');const [to,setTo]=useState('');const [kind,setKind]=useState('sales');
 const start=from?new Date(from+'T00:00:00'):undefined;const end=to?new Date(to+'T00:00:00'):undefined;
 const filteredSales=sales.filter(r=>withinDates(r.date,start,end));const filteredExpenses=expenses.filter(r=>withinDates(r.date,start,end));const filteredTransactions=transactions.filter(r=>withinDates(r.date,start,end));
 const income=filteredSales.reduce((sum,r)=>sum+r.amount,0);const cost=filteredExpenses.reduce((sum,r)=>sum+r.amount,0);
 const rows=kind==='sales'?filteredSales.map(r=>[r.date,r.invoiceNumber,r.client,r.amount,r.status]):kind==='expenses'?filteredExpenses.map(r=>[r.date,r.title,r.category,r.amount,r.status]):filteredTransactions.map(r=>[r.date,r.description,r.category,r.type==='income'?r.amount:-r.amount,r.paymentMethod]);
 const table={title:(kind==='sales'?'Продажи':kind==='expenses'?'Расходы':'Движение денег')+' '+(from||'начало')+' — '+(to||'сегодня'),headers:['Дата','Документ / описание','Клиент / категория','Сумма, ₸','Статус / способ оплаты'],rows};
 const invalidRange=Boolean(from&&to&&from>to);
 return <PageContainer><h1 className="text-2xl font-semibold mb-6">Отчёты</h1><div className="flex flex-wrap items-end gap-4 mb-6"><div><Label htmlFor="from">С</Label><Input id="from" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></div><div><Label htmlFor="to">По</Label><Input id="to" type="date" value={to} onChange={e=>setTo(e.target.value)}/></div><select aria-label="Тип отчёта" className={nativeSelectClass+" w-auto"} value={kind} onChange={e=>setKind(e.target.value)}><option value="sales">Продажи</option><option value="expenses">Расходы</option><option value="transactions">Движение денег</option></select><Button disabled={loading||Boolean(error)||invalidRange||!rows.length} onClick={()=>downloadCsv(table)}>CSV для Excel</Button><Button disabled={loading||Boolean(error)||invalidRange||!rows.length} variant="outline" onClick={()=>printTable(table)}>Печать / PDF</Button></div>{invalidRange&&<p role="alert">Начало периода должно быть не позже окончания.</p>}{error&&<p role="alert">Не удалось загрузить отчёт: {error.message}</p>}{loading?<p>Загрузка…</p>:<><div className="grid md:grid-cols-3 gap-4 mb-6"><DashboardCard title="Продажи">{income.toLocaleString('ru-RU')} ₸</DashboardCard><DashboardCard title="Расходы">{cost.toLocaleString('ru-RU')} ₸</DashboardCard><DashboardCard title="Продажи минус расходы">{(income-cost).toLocaleString('ru-RU')} ₸</DashboardCard></div><p className="text-sm text-muted-foreground mb-3">Продажи и расходы считаются по датам записей. Движение денег формируется отдельно из раздела «Операции».</p><div className="overflow-auto bg-white rounded-xl border"><table className="w-full text-sm"><thead><tr>{table.headers.map(h=><th className="p-3 text-left" key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr className="border-t" key={i}>{row.map((cell,j)=><td className="p-3" key={j}>{cell}</td>)}</tr>)}</tbody></table>{!rows.length&&<p className="p-6">За выбранный период нет записей.</p>}</div></>}</PageContainer>;
}
