import DashboardCard from '@/components/dashboard/DashboardCard';
import {Button} from '@/components/ui/button';
import type {PayrollRecord} from '@/pages/Payroll';
import {downloadCsv,printTable} from '@/utils/exportData';
export default function PayrollSummaryCards({payrolls}:{payrolls:PayrollRecord[]}){
 const active=payrolls.filter(p=>p.status!=='Отменено');
 const table={title:'Платёжные ведомости',headers:['Период','Сотрудники','Начислено','Удержано','К выплате','Статус'],rows:payrolls.map(p=>[p.period,p.employees,p.totalSalary,p.taxes,p.netPayout,p.status])};
 return <div className="grid md:grid-cols-3 gap-4 mb-6"><DashboardCard title="Начислено по ведомостям">{active.reduce((s,p)=>s+p.totalSalary,0).toLocaleString('ru-RU')} ₸</DashboardCard><DashboardCard title="Удержано с работников">{active.reduce((s,p)=>s+p.taxes,0).toLocaleString('ru-RU')} ₸</DashboardCard><DashboardCard title="Экспорт"><Button disabled={!payrolls.length} onClick={()=>downloadCsv(table)}>CSV для Excel</Button><Button disabled={!payrolls.length} variant="outline" onClick={()=>printTable(table)}>Печать / PDF</Button></DashboardCard></div>;
}
