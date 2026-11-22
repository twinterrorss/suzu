import React, { useState } from "react";
import PageContainer from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import {
  Download, Plus,
} from "lucide-react";
import CustomButton from "@/components/ui/CustomButton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useTransactionsLogic } from "@/hooks/useTransactionsLogic";
import TransactionDialog from "@/components/transactions/TransactionDialog";
import TransactionDeleteDialog from "@/components/transactions/TransactionDeleteDialog";
import TransactionTable from "@/components/transactions/TransactionTable";
import TransactionFilters from "@/components/transactions/TransactionFilters";
import { downloadCsv, downloadExcel, printTable, type ExportTable } from "@/utils/exportData";
import { toast } from "sonner";

const Transactions = () => {
  const {
    filters,
    setFilters,
    handleClearFilters,
    visibleTransactions,
    transactionsQuery,
    searchQuery,
    setSearchQuery,
    showNewTransactionDialog,
    setShowNewTransactionDialog,
    transactionBeingEdited,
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
  } = useTransactionsLogic();
  const [exporting, setExporting] = useState(false);
  const exportDisabled = transactionsQuery.isPending || transactionsQuery.isFetching || transactionsQuery.isError || !visibleTransactions.length || exporting;
  const exportTable: ExportTable = {
    title: 'Операции',
    headers: ['Дата', 'Описание', 'Категория', 'Тип', 'Сумма, ₸', 'Способ оплаты', 'Ссылка'],
    rows: visibleTransactions.map(transaction => [
      transaction.date,
      transaction.description,
      transaction.category,
      transaction.type === 'income' ? 'Доход' : 'Расход',
      transaction.type === 'income' ? transaction.amount : -transaction.amount,
      transaction.paymentMethod,
      transaction.reference,
    ]),
  };
  const exportTransactions = async (format: 'csv' | 'excel' | 'print') => {
    if (exportDisabled) return;
    setExporting(true);
    try {
      if (format === 'csv') downloadCsv(exportTable);
      else if (format === 'excel') await downloadExcel(exportTable, [0]);
      else printTable(exportTable);
    } catch {
      toast.error('Не удалось подготовить экспорт. Попробуйте ещё раз.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Операции</h1>
            <p className="text-muted-foreground mt-1">Управление и отслеживание всех финансовых операций</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="shrink-0" disabled={exportDisabled}>
                  <Download className="mr-2 h-4 w-4" />
                  Экспорт
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void exportTransactions('csv')}>Экспорт в CSV</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void exportTransactions('excel')}>Экспорт в Excel</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void exportTransactions('print')}>Печать / PDF</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {/* Filter and add transaction buttons */}
            <TransactionFilters
              filters={filters}
              onFiltersChange={setFilters}
              onClearFilters={handleClearFilters}
            />
            <CustomButton
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                resetForm();
                setShowNewTransactionDialog(true);
              }}
              size="sm"
              className="shrink-0"
            >
              Добавить операцию
            </CustomButton>
          </div>
        </div>
        <div className="rounded-md border">
          <div className="p-3 border-b bg-muted/50">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium">Все операции</div>
            </div>
          </div>
          {transactionsQuery.isPending ? (
            <p className="p-6 text-sm text-muted-foreground" role="status">Загрузка операций…</p>
          ) : transactionsQuery.isError ? (
            <div className="p-6 space-y-3" role="alert">
              <p>Не удалось загрузить операции. Повторите попытку.</p>
              <Button variant="outline" disabled={transactionsQuery.isFetching} onClick={() => void transactionsQuery.refetch()}>Повторить загрузку</Button>
            </div>
          ) : <TransactionTable
            transactions={visibleTransactions}
            onEdit={editTransaction}
            onDelete={deleteTransaction}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
          />}
        </div>
      </div>
      {/* Диалог добавления/редактирования операции */}
      <TransactionDialog
        open={showNewTransactionDialog}
        onOpenChange={setShowNewTransactionDialog}
        formData={formData}
        setFormData={setFormData}
        onSave={saveTransaction}
        isEdit={!!transactionBeingEdited}
      />
      {/* Delete confirmation dialog */}
      <TransactionDeleteDialog
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        transaction={transactionToDelete}
        onDelete={handleDeleteTransaction}
      />
    </PageContainer>
  );
};

export default Transactions;
