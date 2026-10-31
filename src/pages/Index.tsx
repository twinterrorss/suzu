import React from 'react';
import { useNavigate } from 'react-router-dom';
import PageContainer from '@/components/layout/PageContainer';
import DashboardCard from '@/components/dashboard/DashboardCard';
import BankAccountsCard from '@/components/dashboard/BankAccountsCard';
import { Button } from '@/components/ui/button';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie,
  Tooltip,
  Legend,
  Area,
  AreaChart
} from 'recharts';
import { ChartContainer } from '@/components/ui/chart';
import { getCurrentRuMonth } from '@/utils/ruMonthName';
import { useDemoMode } from '@/contexts/demo';

// Mock data for bank accounts
const bankAccounts = {
  checking: 12983,
  credit: 7017
};

// Mock data for profit and loss
const profitLoss = {
  net: 20000,
  expenses: 80000,
  income: 100000
};

// Mock data for expenses
const expenses = {
  total: 80000,
  breakdown: [
    { name: 'Аренда', value: 15000, color: '#10B981', percentage: 18.8 },
    { name: 'Автомобиль', value: 55000, color: '#0EA5E9', percentage: 68.8 },
    { name: 'Офис', value: 8000, color: '#F59E0B', percentage: 10.0 },
    { name: 'Другое', value: 2000, color: '#EF4444', percentage: 2.5 }
  ]
};

// Mock data for sales - enhanced with more detail
const salesData = [
  { month: 'Пн', amount: 9000, target: 10000 },
  { month: 'Вт', amount: 3000, target: 8000 },
  { month: 'Ср', amount: 5000, target: 9000 },
  { month: 'Чт', amount: 15000, target: 12000 },
  { month: 'Пт', amount: 12000, target: 11000 },
  { month: 'Сб', amount: 8000, target: 7000 },
  { month: 'Вс', amount: 6000, target: 5000 }
];

// Bank accounts data for pie chart
const bankAccountsChartData = [
  { name: 'Расчетный счет', value: 12983, color: '#10B981' },
  { name: 'Наличные', value: 7017, color: '#0EA5E9' }
];

// Mock data for invoices
const invoices = {
  total: 5285.52,
  overdue: 1525.50,
  current: 3756.84
};

// Mock data for cash flow
const cashflowData = [
  { month: 'ФЕВ', in: 9000, out: 5000 },
  { month: 'МАР', in: 11000, out: 6000 },
  { month: 'АПР', in: 13000, out: 7000 },
  { month: 'МАЙ', in: 12000, out: 8000 },
];

// Format currency
const formatCurrency = (value: number): string => {
  return new Intl.NumberFormat('ru-KZ', { 
    style: 'currency', 
    currency: 'KZT',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    currencyDisplay: 'narrowSymbol'
  }).format(value).replace('KZT', '₸');
};

const Index = () => {
  const { isDemo } = useDemoMode();
  const navigate = useNavigate();
  const currentMonth = getCurrentRuMonth();

  // Data-scoped constant selection
  const bankAccounts = isDemo
    ? { checking: 12983, credit: 7017 }
    : { checking: 0, credit: 0 };
  const profitLoss = isDemo
    ? { net: 20000, expenses: 80000, income: 100000 }
    : { net: 0, expenses: 0, income: 0 };
  const expenses = isDemo
    ? {
        total: 80000,
        breakdown: [
          { name: 'Аренда', value: 15000, color: '#10B981', percentage: 18.8 },
          { name: 'Автомобиль', value: 55000, color: '#0EA5E9', percentage: 68.8 },
          { name: 'Офис', value: 8000, color: '#F59E0B', percentage: 10.0 },
          { name: 'Другое', value: 2000, color: '#EF4444', percentage: 2.5 }
        ]
      }
    : { total: 0, breakdown: [] };
  const salesData = isDemo
    ? [
        { month: 'Пн', amount: 9000, target: 10000 },
        { month: 'Вт', amount: 3000, target: 8000 },
        { month: 'Ср', amount: 5000, target: 9000 },
        { month: 'Чт', amount: 15000, target: 12000 },
        { month: 'Пт', amount: 12000, target: 11000 },
        { month: 'Сб', amount: 8000, target: 7000 },
        { month: 'Вс', amount: 6000, target: 5000 }
      ]
    : [];
  const bankAccountsChartData = isDemo
    ? [
        { name: 'Расчетный счет', value: 12983, color: '#10B981' },
        { name: 'Наличные', value: 7017, color: '#0EA5E9' }
      ]
    : [];
  const invoices = isDemo
    ? { total: 5285.52, overdue: 1525.50, current: 3756.84 }
    : { total: 0, overdue: 0, current: 0 };
  const cashflowData = isDemo
    ? [
        { month: 'ФЕВ', in: 9000, out: 5000 },
        { month: 'МАР', in: 11000, out: 6000 },
        { month: 'АПР', in: 13000, out: 7000 },
        { month: 'МАЙ', in: 12000, out: 8000 }
      ]
    : [];

  return (
    <PageContainer>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-gray-900">Обзор бизнеса</h1>
        <div className="h-1 w-32 bg-primary mt-2"></div>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* Банковские счета */}
        <DashboardCard title="Банковские счета">
          <div className="space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <div className="text-sm text-muted-foreground mb-1">Общий баланс</div>
                <div className="text-3xl font-semibold">₸{(bankAccounts.checking + bankAccounts.credit).toLocaleString()}</div>
              </div>
              {isDemo && bankAccountsChartData.length > 0 && (
                <div className="w-20 h-20">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={bankAccountsChartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={25}
                        outerRadius={40}
                        paddingAngle={2}
                        dataKey="value"
                        stroke="none"
                      >
                        {bankAccountsChartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4 pt-4 border-t">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-3 h-3 rounded-full bg-primary"></div>
                  <div className="text-sm text-muted-foreground">Расчетный счет</div>
                </div>
                <div className="text-xl font-semibold">₸{bankAccounts.checking.toLocaleString()}</div>
              </div>
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-3 h-3 rounded-full bg-secondary"></div>
                  <div className="text-sm text-muted-foreground">Наличные</div>
                </div>
                <div className="text-xl font-semibold">₸{bankAccounts.credit.toLocaleString()}</div>
              </div>
            </div>
          </div>
        </DashboardCard>
        {/* Profit & Loss */}
        <DashboardCard title="Прибыль и убытки" subtitle={currentMonth}>
          <div className="text-3xl font-semibold mb-2">₸{profitLoss.net.toLocaleString()}</div>
          <div className="text-sm text-gray-600 mb-4">Чистый доход за {currentMonth.toLowerCase()}</div>
          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span>Расходы</span>
                <span>₸{profitLoss.expenses.toLocaleString()}</span>
              </div>
              <div className="h-2 bg-secondary/20 rounded-full overflow-hidden">
                <div className="h-full w-4/5 bg-secondary rounded-full"></div>
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span>Доходы</span>
                <span>₸{profitLoss.income.toLocaleString()}</span>
              </div>
              <div className="h-2 bg-primary/20 rounded-full overflow-hidden">
                <div className="h-full w-full bg-primary rounded-full"></div>
              </div>
            </div>
          </div>
        </DashboardCard>

        {/* Expenses with Pie Chart */}
        <DashboardCard title="Расходы" subtitle={currentMonth}>
          <div className="flex justify-between items-start mb-4">
            <div>
              <div className="text-3xl font-semibold">₸{expenses.total.toLocaleString()}</div>
              <div className="text-sm text-muted-foreground mt-1">Общие расходы</div>
            </div>
            {isDemo && expenses.breakdown.length > 0 && (
              <div className="w-24 h-24">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenses.breakdown}
                      cx="50%"
                      cy="50%"
                      innerRadius={30}
                      outerRadius={48}
                      paddingAngle={1}
                      dataKey="value"
                      stroke="none"
                    >
                      {expenses.breakdown.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
          {isDemo && expenses.breakdown.length > 0 ? (
            <div className="space-y-3">
              {expenses.breakdown.map((item, index) => (
                <div key={index} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }}></div>
                    <span className="text-sm">{item.name}</span>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold">₸{item.value.toLocaleString()}</div>
                    <div className="text-xs text-muted-foreground">{item.percentage}%</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="h-20 flex items-center justify-center text-xs text-muted-foreground">Нет данных</div>
          )}
        </DashboardCard>

        {/* Sales with Area Chart */}
        <DashboardCard title="Продажи" subtitle={currentMonth}>
          <div className="text-3xl font-semibold mb-2">₸{isDemo ? "58 000" : "0"}</div>
          <div className="text-sm text-muted-foreground mb-4">За неделю</div>
          <div className="h-48">
            {isDemo && salesData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={salesData}
                  margin={{ top: 10, right: 10, left: 10, bottom: 10 }}
                >
                  <defs>
                    <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.1}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 16000]} axisLine={false} tickLine={false} />
                  <Tooltip 
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: '8px'
                    }}
                    formatter={(value: number | string | Array<number | string>, name: string) => [
                      `₸${value.toLocaleString()}`,
                      name === 'amount' ? 'Продажи' : 'Цель'
                    ]}
                  />
                  <Area 
                    type="monotone" 
                    dataKey="amount" 
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    fill="url(#salesGradient)"
                    dot={{ fill: 'hsl(var(--primary))', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 6, fill: 'hsl(var(--primary))' }}
                  />
                  <Line 
                    type="monotone" 
                    dataKey="target" 
                    stroke="hsl(var(--secondary))"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    dot={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-muted-foreground">Нет данных</div>
            )}
          </div>
        </DashboardCard>

        {/* Invoices */}
        <DashboardCard title="Счета">
          {isDemo ? (
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span>Неоплаченные</span>
                  <span>За последние 365 дней</span>
                </div>
                <div className="text-2xl font-semibold">₸ {invoices.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
              </div>
              <div className="flex gap-4">
                <div className="flex-1">
                  <div className="text-sm text-gray-600 mb-1">Просроченные</div>
                  <div className="text-xl font-semibold text-red-500">₸{invoices.overdue.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                </div>
                <div className="flex-1">
                  <div className="text-sm text-gray-600 mb-1">Не просроченные</div>
                  <div className="text-xl font-semibold text-gray-900">₸{invoices.current.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                </div>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div className="h-full w-1/3 bg-red-500 rounded-full"></div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center h-28 text-muted-foreground text-xs">Нет данных</div>
          )}
        </DashboardCard>

        {/* Cash Flow with Enhanced Bar Chart */}
        <DashboardCard title="Денежный поток">
          <div className="flex items-center justify-between mb-2">
            <div className="text-2xl font-semibold">₸{isDemo ? "16к" : "0"}</div>
            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-1">
                <div className="w-3 h-3 rounded bg-primary"></div>
                <span>Приход</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-3 h-3 rounded bg-secondary"></div>
                <span>Расход</span>
              </div>
            </div>
          </div>
          <div className="text-sm text-muted-foreground mb-4">Текущий баланс</div>
          <div className="h-48">
            {isDemo && cashflowData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={cashflowData}
                  margin={{ top: 10, right: 10, left: 10, bottom: 10 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 15000]} axisLine={false} tickLine={false} />
                  <Tooltip 
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: '8px'
                    }}
                    formatter={(value: number | string | Array<number | string>, name: string) => [
                      `₸${value.toLocaleString()}`,
                      name === 'in' ? 'Приход' : 'Расход'
                    ]}
                  />
                  <Bar dataKey="in" fill="hsl(var(--primary))" name="Приход" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="out" fill="hsl(var(--secondary))" name="Расход" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-muted-foreground">Нет данных</div>
            )}
          </div>
        </DashboardCard>
      </div>
      
      <div className="mt-8 flex justify-center">
        <Button 
          variant="default" 
          className="px-8" 
          onClick={() => navigate('/dashboard')}
        >
          Перейти в расширенный обзор
        </Button>
      </div>
    </PageContainer>
  );
};

export default Index;

// WARNING: This file is now very long (~232 lines)! 
// Please consider refactoring into smaller files (cards, demo config, etc) for maintainability.
