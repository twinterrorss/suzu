import {useCollection} from './useCollection';
import type {Sale} from './useSalesLogic';
import type {Transaction} from './useTransactionsLogic';
import type {Expense} from '@/pages/Expenses';
import {useMemo} from 'react';
import {signed} from '@/lib/returns';
/**
 * Sales, expenses and money for taxes, declarations, reports and the dashboard. Debts on the day accounting
 * started in Suzu (`openingBalance`, transferred from 1C) are left out: they are income and expenses of
 * earlier periods, already declared there. Returns count with a minus (see lib/returns).
 */
export function useLedger(){
 const [allSales,,salesQuery]=useCollection<Sale>('sales');
 const [allExpenses,,expensesQuery]=useCollection<Expense>('expenses');
 const [transactions,,transactionsQuery]=useCollection<Transaction>('transactions');
 const sales=useMemo(()=>allSales.filter(row=>!row.openingBalance).map(signed),[allSales]);
 const expenses=useMemo(()=>allExpenses.filter(row=>!row.openingBalance).map(signed),[allExpenses]);
 return {sales,expenses,transactions,loading:salesQuery.isLoading||expensesQuery.isLoading||transactionsQuery.isLoading,error:salesQuery.error||expensesQuery.error||transactionsQuery.error};
}
