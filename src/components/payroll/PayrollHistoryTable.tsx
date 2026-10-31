import {downloadCsv} from '@/utils/exportData';

import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

import type {PayrollRecord} from '@/utils/payroll';

interface PayrollHistoryTableProps {
  payrolls: PayrollRecord[];
  onViewPayroll: (payroll: PayrollRecord) => void;
}

const PayrollHistoryTable: React.FC<PayrollHistoryTableProps> = ({ payrolls, onViewPayroll }) => {
  return (
    <div className="space-y-4">
      {/* Desktop Table */}
      <div className="hidden lg:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px]">
            <thead>
              <tr className="border-b text-left">
                <th className="pb-3 font-medium text-sm whitespace-nowrap">Период</th>
                <th className="pb-3 font-medium text-sm whitespace-nowrap">Сотрудники</th>
                <th className="pb-3 font-medium text-sm whitespace-nowrap">Общая сумма</th>
                <th className="pb-3 font-medium text-sm whitespace-nowrap">Налоги и отчисления</th>
                <th className="pb-3 font-medium text-sm whitespace-nowrap">К выплате</th>
                <th className="pb-3 font-medium text-sm whitespace-nowrap">Статус</th>
                <th className="pb-3 font-medium text-sm text-right whitespace-nowrap">Действия</th>
              </tr>
            </thead>
            <tbody>
              {payrolls.map(payroll => (
                <tr key={payroll.id} className="border-b hover:bg-gray-50">
                  <td className="py-4 text-sm whitespace-nowrap">{payroll.period}</td>
                  <td className="py-4 text-sm">{payroll.employees}</td>
                  <td className="py-4 text-sm whitespace-nowrap">{payroll.totalSalary.toLocaleString()} ₸</td>
                  <td className="py-4 text-sm whitespace-nowrap">{payroll.taxes.toLocaleString()} ₸</td>
                  <td className="py-4 text-sm whitespace-nowrap">{payroll.netPayout.toLocaleString()} ₸</td>
                  <td className="py-4">
                    <span className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap ${
                      payroll.status === 'Выплачено' ? 'bg-green-100 text-green-800' : 
                      payroll.status === 'Ожидается' ? 'bg-yellow-100 text-yellow-800' : 
                      'bg-red-100 text-red-800'
                    }`}>
                      {payroll.status}
                    </span>
                  </td>
                  <td className="py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <Button 
                        variant="ghost" 
                        size="sm"
                        className="text-sm px-3"
                        onClick={() => onViewPayroll(payroll)}
                      >
                        Просмотр
                      </Button>
                      <Button 
                        variant="ghost" 
                        size="sm"
                        className="text-sm px-3"
                      onClick={()=>downloadCsv({title:'Ведомость '+payroll.period,headers:['Сотрудник','Начислено','Удержания','К выплате'],rows:(payroll.employeeEntries??[]).map(e=>[e.name,e.grossSalary,e.taxes,e.netSalary])})}
>
                        Скачать
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="lg:hidden space-y-3">
        {payrolls.map(payroll => (
          <Card key={payroll.id}>
            <CardContent className="p-4">
              <div className="flex justify-between items-start mb-3">
                <div>
                  <div className="font-medium text-base">{payroll.period}</div>
                  <div className="text-sm text-gray-600">{payroll.employees} сотрудников</div>
                </div>
                <span className={`px-2 py-1 rounded text-xs font-medium ${
                  payroll.status === 'Выплачено' ? 'bg-green-100 text-green-800' : 
                  payroll.status === 'Ожидается' ? 'bg-yellow-100 text-yellow-800' : 
                  'bg-red-100 text-red-800'
                }`}>
                  {payroll.status}
                </span>
              </div>
              
              <div className="grid grid-cols-2 gap-3 text-sm mb-4">
                <div>
                  <div className="text-gray-600">Общая сумма</div>
                  <div className="font-medium">{payroll.totalSalary.toLocaleString()} ₸</div>
                </div>
                <div>
                  <div className="text-gray-600">К выплате</div>
                  <div className="font-medium">{payroll.netPayout.toLocaleString()} ₸</div>
                </div>
                <div className="col-span-2">
                  <div className="text-gray-600">Налоги и отчисления</div>
                  <div className="font-medium">{payroll.taxes.toLocaleString()} ₸</div>
                </div>
              </div>
              
              <div className="flex gap-2">
                <Button 
                  variant="outline" 
                  size="sm"
                  className="flex-1"
                  onClick={() => onViewPayroll(payroll)}
                >
                  Просмотр
                </Button>
                <Button 
                  variant="outline" 
                  size="sm"
                  className="flex-1"
                onClick={()=>downloadCsv({title:'Ведомость '+payroll.period,headers:['Сотрудник','Начислено','Удержания','К выплате'],rows:(payroll.employeeEntries??[]).map(e=>[e.name,e.grossSalary,e.taxes,e.netSalary])})}
>
                  Скачать
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default PayrollHistoryTable;
