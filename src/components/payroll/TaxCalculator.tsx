
import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface TaxCalculation {
  pensionContribution: number;
  incomeTax: number;
  socialTax: number;
  socialContributions: number;
  medicalInsurance: number;
  totalTaxes: number;
  netSalary: number;
}

interface TaxCalculatorProps {
  grossSalaryInput: string;
  taxCalculation: TaxCalculation;
  onCalculatorInput: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const TaxCalculator: React.FC<TaxCalculatorProps> = ({ 
  grossSalaryInput, 
  taxCalculation, 
  onCalculatorInput 
}) => {
  return (
    <div className="space-y-4 lg:space-y-6">
      <div className="bg-gray-50 p-3 lg:p-4 rounded-md">
        <h3 className="font-medium mb-3 text-sm lg:text-base">Калькулятор зарплаты — 2026</h3><p className="text-xs mb-3">Резидент без льгот; базовый вычет 30 МРП; доход с начала года до этого месяца — 0. Для иных параметров используйте раздел «Налоги КЗ».</p>
        <div className="space-y-3 lg:space-y-4">
          <div>
            <Label htmlFor="grossSalary" className="text-sm lg:text-base">Начисленная зарплата (тенге)</Label>
            <Input 
              id="grossSalary" 
              type="number" 
              value={grossSalaryInput} 
              onChange={onCalculatorInput}
              className="text-sm lg:text-base"
            />
          </div>
          
          <div>
            <h4 className="text-sm font-medium mb-2">Расчет налогов:</h4>
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 sm:gap-2">
                <span className="text-xs lg:text-sm text-gray-600">Обязательные пенсионные взносы (10%)</span>
                <span className="font-medium text-sm lg:text-base whitespace-nowrap">{taxCalculation.pensionContribution.toLocaleString()} ₸</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 sm:gap-2">
                <span className="text-xs lg:text-sm text-gray-600">Индивидуальный подоходный налог (10%)</span>
                <span className="font-medium text-sm lg:text-base whitespace-nowrap">{taxCalculation.incomeTax.toLocaleString()} ₸</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 sm:gap-2">
                <span className="text-xs lg:text-sm text-gray-600">Социальные отчисления работодателя (5%)</span>
                <span className="font-medium text-sm lg:text-base whitespace-nowrap">{taxCalculation.socialContributions.toLocaleString()} ₸</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 sm:gap-2">
                <span className="text-xs lg:text-sm text-gray-600">Взносы ОСМС (2%)</span>
                <span className="font-medium text-sm lg:text-base whitespace-nowrap">{taxCalculation.medicalInsurance.toLocaleString()} ₸</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center font-medium gap-1 sm:gap-2 pt-2 border-t">
                <span className="text-sm lg:text-base">Удержания из зарплаты</span>
                <span className="text-sm lg:text-base whitespace-nowrap">{taxCalculation.totalTaxes.toLocaleString()} ₸</span>
              </div>
            </div>
          </div>
          
          <div className="pt-2 border-t">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 sm:gap-2">
              <span className="text-sm font-medium">Зарплата к выплате</span>
              <span className="text-lg font-semibold whitespace-nowrap">{taxCalculation.netSalary.toLocaleString()} ₸</span>
            </div>
          </div>
        </div>
      </div>
      
      <div>
        <h3 className="font-medium mb-2 text-sm lg:text-base">Сроки сдачи отчетности по зарплате</h3>
        <div className="space-y-2">
          <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-1 lg:gap-2">
            <span className="text-xs lg:text-sm text-gray-600">Форма 200.00 (ОПВ, СО и ИПН)</span>
            <span className="font-medium text-xs lg:text-sm">до 15 числа второго месяца после квартала</span>
          </div>
          <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-1 lg:gap-2">
            <span className="text-xs lg:text-sm text-gray-600">Форма 200.00 (ИПН и СН)</span>
            <span className="font-medium text-xs lg:text-sm">до 15 числа второго месяца, следующего за отчетным кварталом</span>
          </div>
          <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-1 lg:gap-2">
            <span className="text-xs lg:text-sm text-gray-600">Отчисления ОСМС</span>
            <span className="font-medium text-xs lg:text-sm">до 25 числа месяца, следующего за отчетным</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TaxCalculator;
