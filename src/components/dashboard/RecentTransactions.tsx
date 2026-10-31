
import React from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import DashboardCard from './DashboardCard';
import { cn } from '@/lib/utils';
import { ChevronDown, ChevronUp, ArrowUpRight, ArrowDownLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';

// Mock transaction data
const recentTransactions = [
  { 
    id: 'TX-1234',
    description: 'Программные услуги', 
    date: '2023-10-25', 
    amount: 285000,
    type: 'income' 
  },
  { 
    id: 'TX-1233',
    description: 'Аренда офиса', 
    date: '2023-10-24', 
    amount: 120000,
    type: 'expense' 
  },
  { 
    id: 'TX-1232',
    description: 'Оплата клиента: ТехКЗ', 
    date: '2023-10-22', 
    amount: 450000,
    type: 'income' 
  },
  { 
    id: 'TX-1231',
    description: 'Коммунальные платежи', 
    date: '2023-10-20', 
    amount: 35000,
    type: 'expense' 
  },
  { 
    id: 'TX-1230',
    description: 'Маркетинговые услуги', 
    date: '2023-10-18', 
    amount: 75000,
    type: 'expense' 
  },
];

const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat('ru-KZ', { 
    style: 'currency', 
    currency: 'KZT',
    minimumFractionDigits: 0
  }).format(amount);
};

const formatDate = (dateString: string): string => {
  const date = new Date(dateString);
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(date);
};

const RecentTransactions: React.FC = () => {
  return (
    <DashboardCard
      title="Последние операции"
      description="Ваша недавняя финансовая активность"
    >
      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Описание</TableHead>
              <TableHead>Дата</TableHead>
              <TableHead className="text-right">Сумма</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {recentTransactions.map((transaction) => (
              <TableRow key={transaction.id} className="group transition-colors hover:bg-muted/50">
                <TableCell className="font-medium">
                  <div className="flex items-center">
                    <div className={cn(
                      "mr-2 h-8 w-8 rounded-full flex items-center justify-center shrink-0",
                      transaction.type === 'income' 
                        ? "bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400"
                        : "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400"
                    )}>
                      {transaction.type === 'income' 
                        ? <ArrowUpRight className="h-4 w-4" /> 
                        : <ArrowDownLeft className="h-4 w-4" />}
                    </div>
                    <div>
                      <p className="text-sm font-medium">{transaction.description}</p>
                      <p className="text-xs text-muted-foreground">ID: {transaction.id}</p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <span className="text-sm">{formatDate(transaction.date)}</span>
                </TableCell>
                <TableCell className="text-right">
                  <span className={cn(
                    "text-sm font-medium",
                    transaction.type === 'income' ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"
                  )}>
                    {transaction.type === 'income' ? '+' : '-'} {formatCurrency(transaction.amount)}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="outline" size="sm" asChild>
          <Link to="/transactions">Просмотреть все операции</Link>
        </Button>
      </div>
    </DashboardCard>
  );
};

export default RecentTransactions;
