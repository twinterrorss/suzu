import DashboardCard from '@/components/dashboard/DashboardCard';
import type {Expense} from '@/pages/Expenses';
export default function ExpensesSummaryCards({expenses}:{expenses:Expense[]}){
 const total=expenses.reduce((sum,row)=>sum+row.amount,0);
 return <div className="grid md:grid-cols-2 gap-6 mb-8"><DashboardCard title="Расходы за выбранный период"><div className="text-3xl font-semibold">{total.toLocaleString('ru-RU')} ₸</div><p>{expenses.length} записей</p></DashboardCard><DashboardCard title="Последние расходы">{expenses.slice(0,3).map(row=><div key={row.id} className="flex justify-between py-2 border-b"><span>{row.title}</span><span>{row.amount.toLocaleString('ru-RU')} ₸</span></div>)}</DashboardCard></div>;
}
