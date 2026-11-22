import React from "react";
import DataTable from "@/components/ui/DataTable";
import { Eye, Edit, Trash, ArrowUpRight, ArrowDownLeft, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface Transaction {
  id: string;
  description: string;
  category: string;
  date: string;
  amount: number;
  type: "income" | "expense";
  reference?: string;
  paymentMethod: string;
}

interface TransactionTableProps {
  transactions: Transaction[];
  onEdit: (t: Transaction) => void;
  onDelete: (t: Transaction) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
}

const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat("kk-KZ", {
    style: "currency",
    currency: "KZT",
    minimumFractionDigits: 0,
  }).format(amount);
};

const formatDate = (dateString: string): string => {
  const date = new Date(dateString);
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
};

const TransactionTable: React.FC<TransactionTableProps> = ({
  transactions,
  onEdit,
  onDelete,
  searchQuery,
  onSearchChange,
}) => {
  const columns = [
    {
      header: "Операция",
      accessorKey: "description" as keyof Transaction,
      cell: (transaction: Transaction) => (
        <div className="flex items-center">
          <div
            className={cn(
              "mr-3 h-9 w-9 rounded-full flex items-center justify-center shrink-0",
              transaction.type === "income"
                ? "bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400"
                : "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400"
            )}
          >
            {transaction.type === "income" ? (
              <ArrowUpRight className="h-4 w-4" />
            ) : (
              <ArrowDownLeft className="h-4 w-4" />
            )}
          </div>
          <div>
            <p className="font-medium text-sm">{transaction.description}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {transaction.category}
            </p>
          </div>
        </div>
      ),
    },
    {
      header: "Ссылка",
      accessorKey: "reference" as keyof Transaction,
      cell: (transaction: Transaction) => (
        <span className="text-sm">{transaction.reference || "-"}</span>
      ),
    },
    {
      header: "Дата",
      accessorKey: "date" as keyof Transaction,
      cell: (transaction: Transaction) => (
        <span className="text-sm">{formatDate(transaction.date)}</span>
      ),
    },
    {
      header: "Способ оплаты",
      accessorKey: "paymentMethod" as keyof Transaction,
      cell: (transaction: Transaction) => (
        <span className="text-sm">{transaction.paymentMethod}</span>
      ),
    },
    {
      header: "Сумма",
      accessorKey: "amount" as keyof Transaction,
      className: "text-right",
      cell: (transaction: Transaction) => (
        <span
          className={cn(
            "text-sm font-medium",
            transaction.type === "income"
              ? "text-green-600 dark:text-green-400"
              : "text-red-600 dark:text-red-400"
          )}
        >
          {transaction.type === "income" ? "+" : "-"} {formatCurrency(transaction.amount)}
        </span>
      ),
    },
  ];

  const actions = [
    {
      label: "Просмотр деталей",
      onClick: (transaction: Transaction) =>
        toast.info(`Просмотр деталей операции ${transaction.id}`),
      icon: <Eye className="h-4 w-4" />,
    },
    {
      label: "Редактировать",
      onClick: onEdit,
      icon: <Edit className="h-4 w-4" />,
    },
    {
      label: "Удалить",
      onClick: onDelete,
      icon: <Trash className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="relative w-full max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          aria-label="Поиск операций"
          placeholder="Поиск…"
          value={searchQuery}
          onChange={event => onSearchChange(event.target.value)}
          className="pl-9"
        />
      </div>
      <DataTable
        data={transactions}
        columns={columns}
        actions={actions}
        keyField="id"
      />
    </div>
  );
};

export default TransactionTable;
