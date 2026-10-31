import {useCollection} from './useCollection';
import type {Sale} from './useSalesLogic';
import type {Transaction} from './useTransactionsLogic';
import type {Expense} from '@/pages/Expenses';
export function useLedger(){
 const [sales,,salesQuery]=useCollection<Sale>('sales');
 const [expenses,,expensesQuery]=useCollection<Expense>('expenses');
 const [transactions,,transactionsQuery]=useCollection<Transaction>('transactions');
 return {sales,expenses,transactions,loading:salesQuery.isLoading||expensesQuery.isLoading||transactionsQuery.isLoading,error:salesQuery.error||expensesQuery.error||transactionsQuery.error};
}
