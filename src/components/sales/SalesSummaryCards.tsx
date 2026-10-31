
import React from 'react';
import DashboardCard from '@/components/dashboard/DashboardCard';
import { getCurrentRuMonth } from '@/utils/ruMonthName';

const SalesSummaryCards: React.FC = () => {
  const currentMonth = getCurrentRuMonth();

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
      <DashboardCard title="Сводка продаж" subtitle={currentMonth}>
        <div className="text-3xl font-semibold mb-4">24,500 ₸</div>
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-600">Счета</span>
            <span className="font-medium">18,200 ₸</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-600">Полученные платежи</span>
            <span className="font-medium">15,300 ₸</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-600">Ожидающие оплаты</span>
            <span className="font-medium text-amber-600">2,900 ₸</span>
          </div>
        </div>
      </DashboardCard>
      
      <DashboardCard title="Последние продажи">
        <div className="space-y-4">
          <div className="p-3 border rounded-md flex justify-between">
            <div>
              <div className="font-medium">ИНВ-2023-01</div>
              <div className="text-sm text-gray-600">ТОО "Технологические Решения"</div>
            </div>
            <div className="text-right">
              <div className="font-medium">3,450 ₸</div>
              <div className="text-xs text-green-600">Оплачено</div>
            </div>
          </div>
          
          <div className="p-3 border rounded-md flex justify-between">
            <div>
              <div className="font-medium">ИНВ-2023-02</div>
              <div className="text-sm text-gray-600">ТОО "Глобальные Инновации"</div>
            </div>
            <div className="text-right">
              <div className="font-medium">2,800 ₸</div>
              <div className="text-xs text-amber-600">Ожидание</div>
            </div>
          </div>
          
          <div className="p-3 border rounded-md flex justify-between">
            <div>
              <div className="font-medium">ИНВ-2023-03</div>
              <div className="text-sm text-gray-600">ТОО "Акме Корпорация"</div>
            </div>
            <div className="text-right">
              <div className="font-medium">1,950 ₸</div>
              <div className="text-xs text-green-600">Оплачено</div>
            </div>
          </div>
        </div>
      </DashboardCard>
    </div>
  );
};

export default SalesSummaryCards;
