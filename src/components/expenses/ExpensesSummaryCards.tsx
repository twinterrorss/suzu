import DashboardCard from '@/components/dashboard/DashboardCard';
import type {Expense} from '@/pages/Expenses';
import {signedAmount} from '@/lib/returns';
export default function ExpensesSummaryCards({expenses:all}:{expenses:Expense[]}){
 // Debts to suppliers on the day accounting started are not expenses of the period.
 const expenses=all.filter(row=>!row.openingBalance);
 const openingDebt=all.filter(row=>row.openingBalance&&row.status==='ожидание').reduce((sum,row)=>sum+row.amount,0);
 // Returns to suppliers count with a minus.
 const total=expenses.reduce((sum,row)=>sum+signedAmount(row),0);
 const returns=expenses.filter(row=>row.isReturn).reduce((sum,row)=>sum+row.amount,0);
 return <div className="grid md:grid-cols-2 gap-6 mb-8"><DashboardCard title="Расходы за выбранный период"><div className="text-3xl font-semibold">{total.toLocaleString('ru-RU')} ₸</div><p>{expenses.length} записей</p>{returns>0&&<p className="text-sm text-muted-foreground">В т.ч. возвраты поставщикам: −{returns.toLocaleString('ru-RU')} ₸</p>}{openingDebt>0&&<p className="text-sm text-muted-foreground">Долги поставщикам на начало учёта: {openingDebt.toLocaleString('ru-RU')} ₸</p>}</DashboardCard><DashboardCard title="Последние расходы">{expenses.slice(0,3).map(row=><div key={row.id} className="flex justify-between py-2 border-b"><span>{row.title}</span><span>{signedAmount(row).toLocaleString('ru-RU')} ₸</span></div>)}</DashboardCard></div>;
}
