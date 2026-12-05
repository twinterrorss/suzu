import DashboardCard from '@/components/dashboard/DashboardCard';
import type { Sale } from '@/hooks/useSalesLogic';
import { parseBusinessDate } from '@/utils/dates';
import { signedAmount } from '@/lib/returns';

interface SalesSummaryCardsProps {
  sales: Sale[];
  periodLabel: string;
}

const currency = (amount: number) => `${amount.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₸`;

export default function SalesSummaryCards({ sales: all, periodLabel }: SalesSummaryCardsProps) {
  // Debts on the day accounting started are not sales of the period; what is still owed is shown apart.
  const sales = all.filter(sale => !sale.openingBalance);
  const openingDebt = all.filter(sale => sale.openingBalance && sale.status === 'ожидание').reduce((sum, sale) => sum + sale.amount, 0);
  // Returns from buyers count with a minus.
  const total = sales.reduce((sum, sale) => sum + signedAmount(sale), 0);
  const paid = sales.filter(sale => sale.status === 'оплачено').reduce((sum, sale) => sum + signedAmount(sale), 0);
  const pending = sales.filter(sale => sale.status === 'ожидание').reduce((sum, sale) => sum + signedAmount(sale), 0);
  const returns = sales.filter(sale => sale.isReturn).reduce((sum, sale) => sum + sale.amount, 0);
  const recent = [...sales].sort((a, b) => parseBusinessDate(b.date).getTime() - parseBusinessDate(a.date).getTime()).slice(0, 3);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
      <section aria-label="Сводка продаж">
        <DashboardCard title="Сводка продаж" subtitle={periodLabel}>
          <div className="text-3xl font-semibold mb-4" aria-label="Общая сумма продаж">{currency(total)}</div>
          <div className="space-y-4">
            <div className="flex justify-between items-center gap-3">
              <span className="text-sm text-gray-600">Количество продаж</span>
              <span className="font-medium">{sales.length}</span>
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-sm text-gray-600">Оплаченные продажи</span>
              <span className="font-medium">{currency(paid)}</span>
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-sm text-gray-600">Ожидающие оплаты</span>
              <span className="font-medium text-amber-600">{currency(pending)}</span>
            </div>
            {returns > 0 && (
              <div className="flex justify-between items-center gap-3">
                <span className="text-sm text-gray-600">В т.ч. возвраты от покупателей</span>
                <span className="font-medium text-rose-700">−{currency(returns)}</span>
              </div>
            )}
            {openingDebt > 0 && (
              <div className="flex justify-between items-center gap-3">
                <span className="text-sm text-gray-600">Долги покупателей на начало учёта</span>
                <span className="font-medium text-amber-600">{currency(openingDebt)}</span>
              </div>
            )}
          </div>
        </DashboardCard>
      </section>
      <section aria-label="Последние продажи">
        <DashboardCard title="Последние продажи">
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">За выбранный период нет продаж.</p>
          ) : (
            <div className="space-y-4">
              {recent.map(sale => (
                <div key={sale.id} className="p-3 border rounded-md flex justify-between gap-3">
                  <div className="min-w-0 break-words">
                    <div className="font-medium">{sale.invoiceNumber}</div>
                    <div className="text-sm text-gray-600">{sale.client}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-medium">{currency(signedAmount(sale))}</div>
                    <div className={`text-xs ${sale.status === 'оплачено' ? 'text-green-600' : 'text-amber-600'}`}>
                      {sale.status === 'оплачено' ? 'Оплачено' : 'Ожидание'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DashboardCard>
      </section>
    </div>
  );
}
