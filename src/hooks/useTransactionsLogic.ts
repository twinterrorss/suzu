import { useCollection } from '@/hooks/useCollection';

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useTransactionFilters } from "@/hooks/useTransactionFilters";
import { useDemoSaveBlocker, useDemoMode } from "@/contexts/demo";
import { useAuth } from "@/contexts/auth";

export interface Transaction {
  id: string;
  description: string;
  category: string;
  date: string;
  amount: number;
  type: "income" | "expense";
  reference?: string;
  paymentMethod: string;
}

const mockTransactions: Transaction[] = [
  {
    id: 'TX-1001',
    description: 'Оплата за проект клиента',
    category: 'Продажи',
    date: '2023-10-28',
    amount: 540000,
    type: 'income',
    reference: 'ИНВ-5432',
    paymentMethod: 'Банковский перевод'
  },
  {
    id: 'TX-1002',
    description: 'Аренда офиса',
    category: 'Аренда',
    date: '2023-10-25',
    amount: 250000,
    type: 'expense',
    reference: 'АРЕНДА-ОКТ',
    paymentMethod: 'Банковский перевод'
  },
  {
    id: 'TX-1003',
    description: 'Покупка оборудования',
    category: 'Оборудование',
    date: '2023-10-23',
    amount: 145000,
    type: 'expense',
    reference: 'ЗП-8876',
    paymentMethod: 'Кредитная карта'
  },
  {
    id: 'TX-1004',
    description: 'Подписка на ПО',
    category: 'Программное обеспечение',
    date: '2023-10-21',
    amount: 35000,
    type: 'expense',
    reference: 'ПОДП-123',
    paymentMethod: 'Кредитная карта'
  },
  {
    id: 'TX-1005',
    description: 'Консультационные услуги',
    category: 'Услуги',
    date: '2023-10-20',
    amount: 350000,
    type: 'income',
    reference: 'ИНВ-5433',
    paymentMethod: 'Банковский перевод'
  },
  {
    id: 'TX-1006',
    description: 'Зарплата сотрудников',
    category: 'Зарплаты',
    date: '2023-10-18',
    amount: 480000,
    type: 'expense',
    reference: 'ЗП-ОКТ',
    paymentMethod: 'Банковский перевод'
  },
  {
    id: 'TX-1007',
    description: 'Коммунальные платежи',
    category: 'Коммунальные услуги',
    date: '2023-10-15',
    amount: 45000,
    type: 'expense',
    reference: 'КОМ-ОКТ',
    paymentMethod: 'Банковский перевод'
  },
  {
    id: 'TX-1008',
    description: 'Разработка веб-сайта',
    category: 'Продажи',
    date: '2023-10-12',
    amount: 280000,
    type: 'income',
    reference: 'ИНВ-5434',
    paymentMethod: 'Банковский перевод'
  },
  {
    id: 'TX-1009',
    description: 'Маркетинговая кампания',
    category: 'Маркетинг',
    date: '2023-10-10',
    amount: 120000,
    type: 'expense',
    reference: 'МРК-Q4',
    paymentMethod: 'Кредитная карта'
  },
  {
    id: 'TX-1010',
    description: 'Обучающий курс',
    category: 'Образование',
    date: '2023-10-05',
    amount: 85000,
    type: 'expense',
    reference: 'ОБР-2023',
    paymentMethod: 'Кредитная карта'
  },
];

const getInitialFormData = (): Partial<Transaction> => ({
  description: "",
  category: "",
  date: new Date().toISOString().split("T")[0],
  amount: 0,
  type: "expense" as "income" | "expense",
  reference: "",
  paymentMethod: "Банковский перевод",
});

export function useTransactionsLogic() {
  const { isDemo } = useDemoMode();
  const { user } = useAuth();

  // Only use mockTransactions in demo mode, otherwise empty at first login
  const [transactions, setTransactions, transactionsQuery] = useCollection<Transaction>('transactions', mockTransactions);
  const [searchQuery, setSearchQuery] = useState("");
  const [showNewTransactionDialog, setShowNewTransactionDialog] = useState(false);
  const [transactionBeingEdited, setTransactionBeingEdited] = useState<Transaction | null>(null);
  const [transactionToDelete, setTransactionToDelete] = useState<Transaction | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  const [formData, setFormData] = useState<Partial<Transaction>>(getInitialFormData());

  // FILTERS
  const {
    filters,
    setFilters,
    handleClearFilters: clearFilters,
    filteredTransactions,
  } = useTransactionFilters(transactions);

  // Keep table search and exports on the same rows, including after filtering.
  const visibleTransactions = useMemo(() => filteredTransactions.filter(transaction =>
    Object.values(transaction).some(value => value != null && String(value).toLowerCase().includes(searchQuery.toLowerCase()))
  ), [filteredTransactions, searchQuery]);

  const handleClearFilters = () => {
    clearFilters();
    setSearchQuery("");
  };

  const resetForm = () => {
    setFormData(getInitialFormData());
    setTransactionBeingEdited(null);
  };

  // Demo save blockers!
  const demoBlock = useDemoSaveBlocker();

  const saveTransactionLogic = async () => {
    if (!formData.description?.trim() || !formData.category?.trim() || !formData.date || typeof formData.amount !== 'number' || !Number.isFinite(formData.amount) || formData.amount <= 0) {
      toast.error("Пожалуйста, заполните все обязательные поля");
      return;
    }
    if (transactionBeingEdited) {
      const updatedTransactions = transactions.map(t =>
        t.id === transactionBeingEdited.id
          ? { ...t, ...formData, type: (formData.type ?? t.type) as "income" | "expense" }
          : t
      );
      if (!(await setTransactions(updatedTransactions))) return false;
      toast.success("Операция успешно обновлена");
    } else {
      const newTransaction: Transaction = {
        id: crypto.randomUUID(),
        description: formData.description || "",
        category: formData.category || "",
        date: formData.date || new Date().toISOString().split("T")[0],
        amount: formData.amount || 0,
        type: (formData.type || "expense") as "income" | "expense",
        reference: formData.reference,
        paymentMethod: formData.paymentMethod || "Банковский перевод",
      };
      if (!(await setTransactions(rows => [newTransaction, ...rows]))) return false;
      toast.success("Операция успешно добавлена");
    }
    setShowNewTransactionDialog(false);
    resetForm();
  };

  // In demo mode, block saving; otherwise, allow local-only for now
  const saveTransaction = isDemo
    ? demoBlock(saveTransactionLogic)
    : saveTransactionLogic;

  const editTransaction = (transaction: Transaction) => {
    setTransactionBeingEdited(transaction);
    setFormData({ ...transaction });
    setShowNewTransactionDialog(true);
  };

  const handleDeleteTransactionLogic = async () => {
    if (transactionToDelete) {
      if (!(await setTransactions(rows => rows.filter(t => t.id !== transactionToDelete.id)))) return false;
      toast.success("Операция успешно удалена");
    }
    setIsDeleteDialogOpen(false);
    setTransactionToDelete(null);
  };
  const handleDeleteTransaction = isDemo
    ? demoBlock(handleDeleteTransactionLogic)
    : handleDeleteTransactionLogic;

  const deleteTransaction = (transaction: Transaction) => {
    setTransactionToDelete(transaction);
    setIsDeleteDialogOpen(true);
  };

  return {
    transactions,
    setTransactions,
    filteredTransactions,
    visibleTransactions,
    transactionsQuery,
    searchQuery,
    setSearchQuery,
    filters,
    setFilters,
    handleClearFilters,
    showNewTransactionDialog,
    setShowNewTransactionDialog,
    transactionBeingEdited,
    setTransactionBeingEdited,
    formData,
    setFormData,
    saveTransaction,
    editTransaction,
    deleteTransaction,
    transactionToDelete,
    isDeleteDialogOpen,
    setIsDeleteDialogOpen,
    handleDeleteTransaction,
    resetForm,
  };
}

// WARNING: This file is now getting long (~232 lines)! 
// For future maintainability, consider splitting up business logic, filter logic, and demo/mock handling into smaller hooks/modules.
