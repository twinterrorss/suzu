import {useLedger} from '@/hooks/useLedger';
import React, { useRef } from "react";
import { useAuth } from "@/contexts/auth";
import { useDemoMode } from "@/contexts/demo";
import PageContainer from '@/components/layout/PageContainer';
import DashboardCard from '@/components/dashboard/DashboardCard';
import BankAccountsCard from '@/components/dashboard/BankAccountsCard';
import { getCurrentRuMonth } from '@/utils/ruMonthName';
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

// Format currency
const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('ru-KZ', { 
    style: 'currency', 
    currency: 'KZT',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0 
  }).format(value);
};

// Mock data for charts
const demoChartData = {
  expenses: [
    { name: 'Аренда', value: 15000, color: '#10B981', percentage: 18.8 },
    { name: 'Автомобиль', value: 55000, color: '#0EA5E9', percentage: 68.8 },
    { name: 'Офис', value: 8000, color: '#F59E0B', percentage: 10.0 },
    { name: 'Другое', value: 2000, color: '#EF4444', percentage: 2.5 }
  ],
  sales: [
    { month: 'Пн', amount: 9000, target: 10000 },
    { month: 'Вт', amount: 3000, target: 8000 },
    { month: 'Ср', amount: 5000, target: 9000 },
    { month: 'Чт', amount: 15000, target: 12000 },
    { month: 'Пт', amount: 12000, target: 11000 },
    { month: 'Сб', amount: 8000, target: 7000 },
    { month: 'Вс', amount: 6000, target: 5000 }
  ],
  cashflow: [
    { month: 'ФЕВ', in: 9000, out: 5000 },
    { month: 'МАР', in: 11000, out: 6000 },
    { month: 'АПР', in: 13000, out: 7000 },
    { month: 'МАЙ', in: 12000, out: 8000 }
  ],
  bankAccounts: [
    { name: 'Расчетный счет', value: 12983, color: '#10B981' },
    { name: 'Наличные', value: 7017, color: '#0EA5E9' }
  ]
};

const demoDashboardData = {
  checking: 12983,
  credit: 7017,
  net: 20000,
  expenses: 80000,
  income: 100000,
  // ... add any other demo fields you need here, or mock data relevant for the dashboard ...
};

const Dashboard = () => {
  const { user, loading } = useAuth();
  const { isDemo } = useDemoMode();
  const currentMonth = getCurrentRuMonth();

  // Chart refs
  const expensesChartRef = useRef<HTMLDivElement>(null);
  const salesChartRef = useRef<HTMLDivElement>(null);
  const cashflowChartRef = useRef<HTMLDivElement>(null);

  // Show demo data if demo mode enabled
  const ledger=useLedger();
  const sum=(rows: {amount:number}[])=>rows.reduce((sum,row)=>sum+row.amount,0);
  const cash=(bank:boolean)=>ledger.transactions.filter(row=>/банк|банков/i.test(row.paymentMethod)===bank).reduce((sum,row)=>sum+(row.type==='income'?row.amount:-row.amount),0);
  const checking=cash(true),credit=cash(false);
  const dashboardData=isDemo?demoDashboardData:{checking,credit,net:checking+credit,income:sum(ledger.sales),expenses:sum(ledger.expenses)};
  const byCategory=Object.entries(ledger.expenses.reduce<Record<string,number>>((result,row)=>{result[row.category]=(result[row.category]??0)+row.amount;return result;},{}));
  const colors=['#10B981','#0EA5E9','#F59E0B','#EF4444'];
  const mockData=isDemo?demoChartData:{expenses:byCategory.map(([name,value],i)=>({name,value,color:colors[i%colors.length],percentage:dashboardData.expenses?Math.round(value/dashboardData.expenses*1000)/10:0})),sales:ledger.sales.map(row=>({month:row.date,amount:row.amount,target:0})),cashflow:ledger.transactions.map(row=>({month:row.date,in:row.type==='income'?row.amount:0,out:row.type==='expense'?row.amount:0})),bankAccounts:[{name:'Расчётный счёт',value:Math.max(checking,0),color:colors[0]},{name:'Наличные и прочее',value:Math.max(credit,0),color:colors[1]}]};

  if (loading && !isDemo) return <div className="flex items-center justify-center min-h-screen">Загрузка...</div>;

  if (!isDemo && ledger.loading) return <PageContainer><p>Загрузка данных…</p></PageContainer>;
  if (!isDemo && ledger.error) return <PageContainer><p role="alert">Не удалось загрузить данные для сводки. Обновите страницу.</p></PageContainer>;
  // Optionally, show "Demo mode" badge/alert for extra clarity
  return (
    <div>
      {isDemo && (
        <div className="w-full bg-yellow-50 border-b border-yellow-200 text-yellow-800 text-center py-2 font-semibold">
          Демо-режим: изменения не будут сохранены. <span className="ml-2 text-xs">(Вы можете взаимодействовать, но ничего не сохраняется)</span>
        </div>
      )}
      <PageContainer>
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-gray-900">Обзор бизнеса</h1>
          <div className="h-1 w-32 bg-primary mt-2"></div>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* Enhanced: Банковские счета */}
          <DashboardCard title="Банковские счета">
            <div className="space-y-4">
              <div className="flex justify-between items-start">
                <div>
                  <div className="text-sm text-muted-foreground mb-1">Общий баланс</div>
                  <div className="text-3xl font-semibold">₸{dashboardData ? (dashboardData.checking + dashboardData.credit).toLocaleString() : "0"}</div>
                </div>
                {mockData.bankAccounts.length > 0 && (
                  <div className="w-20 h-20">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={mockData.bankAccounts}
                          cx="50%"
                          cy="50%"
                          innerRadius={25}
                          outerRadius={40}
                          paddingAngle={2}
                          dataKey="value"
                          stroke="none"
                        >
                          {mockData.bankAccounts.map((entry, index) => (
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
                  <div className="text-xl font-semibold">₸{dashboardData ? dashboardData.checking.toLocaleString() : "0"}</div>
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-3 h-3 rounded-full bg-secondary"></div>
                    <div className="text-sm text-muted-foreground">Наличные</div>
                  </div>
                  <div className="text-xl font-semibold">₸{dashboardData ? dashboardData.credit.toLocaleString() : "0"}</div>
                </div>
              </div>
            </div>
          </DashboardCard>

          {/* Прибыль и убытки */}
          <DashboardCard title="Прибыль и убытки" subtitle={currentMonth}>
            <div className="text-3xl font-semibold mb-2">₸{dashboardData ? dashboardData.net.toLocaleString() : "0"}</div>
            <div className="text-sm text-gray-600 mb-4">Чистый доход за {currentMonth.toLowerCase()}</div>
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span>Расходы</span>
                  <span>₸{dashboardData ? dashboardData.expenses.toLocaleString() : "0"}</span>
                </div>
                <div className="h-2 bg-secondary/20 rounded-full overflow-hidden">
                  <div className="h-full w-4/5 bg-secondary rounded-full"></div>
                </div>
              </div>
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span>Доходы</span>
                  <span>₸{dashboardData ? dashboardData.income.toLocaleString() : "0"}</span>
                </div>
                <div className="h-2 bg-primary/20 rounded-full overflow-hidden">
                  <div className="h-full w-full bg-primary rounded-full"></div>
                </div>
              </div>
            </div>
          </DashboardCard>
          
          <DashboardCard title="Расходы" subtitle={currentMonth}>
            <div className="flex justify-between items-start mb-4">
              <div>
                <div className="text-3xl font-semibold">₸{dashboardData ? dashboardData.expenses.toLocaleString() : "0"}</div>
                <div className="text-sm text-muted-foreground mt-1">Общие расходы</div>
              </div>
              {mockData.expenses.length > 0 && (
                <div className="w-24 h-24">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={mockData.expenses}
                        cx="50%"
                        cy="50%"
                        innerRadius={30}
                        outerRadius={48}
                        paddingAngle={1}
                        dataKey="value"
                        stroke="none"
                      >
                        {mockData.expenses.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
            {mockData.expenses.length > 0 ? (
              <div className="space-y-3">
                {mockData.expenses.map((item, index) => (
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
          
          <DashboardCard title="Продажи" subtitle={currentMonth}>
            <div className="text-3xl font-semibold mb-2">₸{isDemo ? "58 000" : "0"}</div>
            <div className="text-sm text-muted-foreground mb-4">За неделю</div>
            <div className="h-48">
              {mockData.sales.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={mockData.sales}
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
          
          {/* Invoices and Cash Flow cards (keep existing code) */}
          <DashboardCard title="Счета">
            {isDemo ? (
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span>Неоплаченные</span>
                    <span>За последние 365 дней</span>
                  </div>
                  <div className="text-2xl font-semibold">₸ 5 285,52</div>
                </div>
                <div className="flex gap-4">
                  <div className="flex-1">
                    <div className="text-sm text-gray-600 mb-1">Просроченные</div>
                    <div className="text-xl font-semibold text-red-500">₸1 525,50</div>
                  </div>
                  <div className="flex-1">
                    <div className="text-sm text-gray-600 mb-1">Не просроченные</div>
                    <div className="text-xl font-semibold text-gray-900">₸3 756,84</div>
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
              {mockData.cashflow.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={mockData.cashflow}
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
      </PageContainer>
    </div>
  );
};

export default Dashboard;

// This file is long and could benefit from refactor (split demo stats, charts, etc.)
