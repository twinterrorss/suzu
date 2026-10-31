import {withinDates} from '@/utils/dates';

import { useState, useMemo } from "react";

export interface Transaction {
  id: string;
  description: string;
  category: string;
  date: string;
  amount: number;
  type: 'income' | 'expense';
  reference?: string;
  paymentMethod: string;
}

export interface TransactionFilterState {
  type: string;
  category: string;
  paymentMethod: string;
  dateFrom: Date | undefined;
  dateTo: Date | undefined;
  amountFrom: string;
  amountTo: string;
  searchQuery: string;
}

const defaultFilters: TransactionFilterState = {
  type: "all",
  category: "all",
  paymentMethod: "all",
  dateFrom: undefined,
  dateTo: undefined,
  amountFrom: '',
  amountTo: '',
  searchQuery: ''
};

export function useTransactionFilters(initialTransactions: Transaction[]) {
  const [filters, setFilters] = useState<TransactionFilterState>(defaultFilters);

  const handleClearFilters = () => setFilters(defaultFilters);

  const filteredTransactions = useMemo(() => {
    return initialTransactions.filter((tx) => {
      // Тип
      if (filters.type !== 'all' && tx.type !== filters.type) return false;
      // Категория: loose match or 'all'
      if (filters.category !== 'all') {
        if (!tx.category || tx.category.toLowerCase().indexOf(filters.category.toLowerCase()) === -1) return false;
      }
      // Payment method (loose match)
      if (filters.paymentMethod !== 'all') {
        if (!tx.paymentMethod || tx.paymentMethod.toLowerCase().indexOf(filters.paymentMethod.toLowerCase()) === -1) return false;
      }
      // Date range
      if (!withinDates(tx.date,filters.dateFrom,filters.dateTo)) return false;
      // Amount
      if (filters.amountFrom && tx.amount < Number(filters.amountFrom)) return false;
      if (filters.amountTo && tx.amount > Number(filters.amountTo)) return false;
      // Search
      if (filters.searchQuery) {
        const search = filters.searchQuery.toLowerCase();
        if (
          !tx.description?.toLowerCase().includes(search) &&
          !tx.category?.toLowerCase().includes(search) &&
          !tx.reference?.toLowerCase().includes(search)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [initialTransactions, filters]);

  return {
    filters,
    setFilters,
    handleClearFilters,
    filteredTransactions,
  };
}
