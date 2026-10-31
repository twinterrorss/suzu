import React from "react";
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

const Transactions = () => {
  const {
    filters,
    setFilters,
    handleClearFilters,
    filteredTransactions,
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

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Операции</h1>
            <p className="text-muted-foreground mt-1">Управление и отслеживание всех финансовых операций</p>
          </div>
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Download className="mr-2 h-4 w-4" />
                  Экспорт
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem>Экспорт в CSV</DropdownMenuItem>
                <DropdownMenuItem>Экспорт в Excel</DropdownMenuItem>
                <DropdownMenuItem>Экспорт в PDF</DropdownMenuItem>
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
          <TransactionTable
            transactions={filteredTransactions}
            onEdit={editTransaction}
            onDelete={deleteTransaction}
          />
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
