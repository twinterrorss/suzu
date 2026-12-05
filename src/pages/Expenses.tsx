import {parseBusinessDate} from '@/utils/dates';
import { track, countOf, paidOrPending, yesNo } from '@/lib/analytics';
import { useCollection } from '@/hooks/useCollection';
import React, { useState } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import DashboardCard from '@/components/dashboard/DashboardCard';
import { Button } from '@/components/ui/button';
import { Plus, Edit, Trash2 } from 'lucide-react';
import DataTable from '@/components/ui/DataTable';
import { toast } from 'sonner';
import { parse } from 'date-fns';
import ExpensesSummaryCards from '@/components/expenses/ExpensesSummaryCards';
import DateRangeFilter from '@/components/expenses/DateRangeFilter';
import AddExpenseDialog from '@/components/expenses/AddExpenseDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useDemoSaveBlocker } from "@/contexts/demo";
import { VAT_RATE_SHORT, withVat, type VatFields, type VatRate } from '@/utils/vat';
import { RETURN_BADGE } from '@/lib/returns';

export interface Expense extends VatFields {
  id: string;
  title: string;
  category: string;
  date: string;
  amount: number;
  status: 'оплачено' | 'ожидание';
  /** Optional link to a contract with a supplier. */
  contractId?: string;
  /** A debt to a supplier on the day accounting started in Suzu (transferred from 1C): not an expense of the period. */
  openingBalance?: true;
  /** Reference of the 1C document the record was transferred from. */
  source1c?: string;
  /** Goods returned to the supplier: reduces expenses and input VAT (see lib/returns). */
  isReturn?: true;
  /** VAT paid on import (customs or EAEU): the whole amount is VAT for offset, customsValue its base (see utils/vat). */
  importVat?: true;
  customsValue?: number;
}

const parseRuDate = parseBusinessDate;

const Expenses = () => {
  const [expenses, setExpenses] = useCollection<Expense>('expenses', [
    { id: 'exp-001', title: 'Аренда офиса', category: 'Аренда', date: '01.05.2023', amount: 2200, status: 'оплачено' },
    { id: 'exp-002', title: 'Интернет услуги', category: 'Коммунальные услуги', date: '05.05.2023', amount: 120, status: 'оплачено' },
    { id: 'exp-003', title: 'Офисные принадлежности', category: 'Канцтовары', date: '15.05.2023', amount: 350, status: 'оплачено' },
    { id: 'exp-004', title: 'Электричество', category: 'Коммунальные услуги', date: '20.05.2023', amount: 180, status: 'оплачено' },
    { id: 'exp-005', title: 'Заработная плата', category: 'Зарплата', date: '25.05.2023', amount: 3500, status: 'оплачено' },
    { id: 'exp-006', title: 'Маркетинговые услуги', category: 'Маркетинг', date: '28.05.2023', amount: 950, status: 'оплачено' },
  ]);
  
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [dateRange, setDateRange] = useState<{ from: Date | undefined; to: Date | undefined }>({ from: undefined, to: undefined });
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [expenseToDelete, setExpenseToDelete] = useState<Expense | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  const handleAddExpense = async ({vatRate, ...expenseData}: Omit<Expense, 'id' | 'date' | 'vatRate' | 'vatAmount'> & {vatRate: VatRate}) => {
    const record: Expense = {
      id: editingExpense?.id ?? crypto.randomUUID(),
      // The dialog does not show these: an edit must keep them (re-import and taxes depend on them).
      ...(editingExpense?.source1c ? { source1c: editingExpense.source1c } : {}),
      ...(editingExpense?.openingBalance ? { openingBalance: true as const } : {}),
      ...expenseData,
      date: editingExpense?.date ?? new Date().toLocaleDateString('ru-RU'),
    };
    // Import VAT has no rate: the whole amount is VAT for offset.
    const newExpense: Expense = record.importVat ? record : withVat(record, vatRate);
    
    if (!(await setExpenses(rows => editingExpense ? rows.map(row => row.id === editingExpense.id ? newExpense : row) : [newExpense, ...rows]))) return false;
    if (!editingExpense) track('expense_created', { status: paidOrPending(newExpense.status), vat: vatRate, with_contract: yesNo(newExpense.contractId), total: countOf(expenses.length + 1) });
    toast.success('Расход сохранён');
    setEditingExpense(null);
    return true;
  };

  const handleDeleteExpenseLogic = async () => {
    if (expenseToDelete) {
      if (!(await setExpenses(rows => rows.filter(e => e.id !== expenseToDelete.id)))) return false;
      toast.success('Расход успешно удален');
    }
    setExpenseToDelete(null);
    setIsDeleteDialogOpen(false);
  };
  const handleDeleteExpense = useDemoSaveBlocker()(handleDeleteExpenseLogic);

  const filteredExpenses = React.useMemo(() => {
    if (!dateRange.from && !dateRange.to) {
      return expenses;
    }
    return expenses.filter(exp => {
      const expDate = parseRuDate(exp.date);
      if (dateRange.from && dateRange.to) {
        return expDate >= new Date(new Date(dateRange.from).setHours(0,0,0,0)) && expDate <= new Date(new Date(dateRange.to).setHours(23,59,59,999));
      }
      if (dateRange.from) {
        return expDate >= new Date(new Date(dateRange.from).setHours(0,0,0,0));
      }
      if (dateRange.to) {
        return expDate <= new Date(new Date(dateRange.to).setHours(23,59,59,999));
      }
      return true;
    });
  }, [expenses, dateRange]);

  const expenseColumns = [
    {
      header: 'Название',
      accessorKey: 'title' as keyof Expense,
      cell: (expense: Expense) => <span>{expense.title}{expense.openingBalance && <span className="ml-2 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">Долг на начало</span>}{expense.isReturn && <span className={RETURN_BADGE}>Возврат</span>}</span>,
    },
    {
      header: 'Категория',
      accessorKey: 'category' as keyof Expense,
    },
    {
      header: 'Дата',
      accessorKey: 'date' as keyof Expense,
    },
    {
      header: 'Сумма',
      accessorKey: 'amount' as keyof Expense,
      cell: (expense: Expense) => <span>{expense.isReturn ? '−' : ''}{expense.amount} ₸</span>,
      className: 'text-right'
    },
    {
      header: 'В т.ч. НДС',
      accessorKey: 'vatAmount' as keyof Expense,
      cell: (expense: Expense) => <span className="text-xs">{expense.importVat ? 'НДС на импорт' : expense.vatRate ? (expense.vatRate === 'none' ? 'Без НДС' : `${expense.vatAmount} ₸ (${VAT_RATE_SHORT[expense.vatRate]})`) : 'не указан'}</span>,
      className: 'text-right'
    },
    {
      header: 'Статус',
      accessorKey: 'status' as keyof Expense,
      cell: (expense: Expense) => (
        <span className={`px-2 py-1 rounded-full text-xs ${
          expense.status === 'оплачено' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
        }`}>
          {expense.status}
        </span>
      )
    }
  ];

  const expenseActions = [
    {
      label: 'Редактировать',
      onClick: (expense: Expense) => {
        setEditingExpense(expense); setIsAddExpenseOpen(true);
      },
      icon: <Edit className="h-4 w-4" />
    },
    {
      label: 'Удалить',
      onClick: (expense: Expense) => {
        setExpenseToDelete(expense);
        setIsDeleteDialogOpen(true);
      },
      icon: <Trash2 className="h-4 w-4" />
    }
  ];

  return (
    <PageContainer>
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Расходы</h1>
          <div className="h-1 w-32 bg-primary mt-2"></div>
        </div>
        <Button 
          onClick={() => { setEditingExpense(null); setIsAddExpenseOpen(true); }} 
          className="flex items-center gap-2"
        >
          <Plus className="h-4 w-4" />
          <span>Добавить расход</span>
        </Button>
      </div>
      
      <ExpensesSummaryCards expenses={filteredExpenses} />
      
      <DateRangeFilter
        dateRange={dateRange}
        setDateRange={setDateRange}
        isCalendarOpen={isCalendarOpen}
        setIsCalendarOpen={setIsCalendarOpen}
      />

      <DashboardCard title="Все расходы">
        <DataTable
          data={filteredExpenses}
          columns={expenseColumns}
          actions={expenseActions}
          keyField="id"
          searchable={true}
        />
      </DashboardCard>

      <AddExpenseDialog
        initial={editingExpense}
        isOpen={isAddExpenseOpen}
        onClose={() => setIsAddExpenseOpen(false)}
        onAddExpense={handleAddExpense}
      />

      {/* Delete confirm dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Удалить расход</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            Вы уверены, что хотите удалить расход{' '}
            <span className="font-bold">{expenseToDelete?.title}</span> ({expenseToDelete?.category})?
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIsDeleteDialogOpen(false)}>Отмена</Button>
            <Button variant="destructive" onClick={handleDeleteExpense}>Удалить</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
};

export default Expenses;
