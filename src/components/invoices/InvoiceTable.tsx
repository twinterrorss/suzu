
import React, { useState } from "react";
import DataTable from "@/components/ui/DataTable";
import InvoiceStatusDropdown from "./InvoiceStatusDropdown";
import InvoicePreviewDialog from "./InvoicePreviewDialog";
import { useInvoices, Invoice } from "@/hooks/useInvoicesLogic";

// Ensure all accessorKey values are valid Invoice keys
const invoiceColumns: {
  header: string;
  accessorKey: keyof Invoice;
  cell?: (item: Invoice) => React.ReactNode;
  className?: string;
}[] = [
  { header: "№", accessorKey: "number" },
  { header: "Клиент", accessorKey: "client" },
  { header: "Дата", accessorKey: "date" },
  { header: "Срок оплаты", accessorKey: "due_date" },
  {
    header: "Сумма",
    accessorKey: "amount",
    cell: (item: Invoice) => <span>{item.amount} ₸</span>,
    className: "text-right",
  },
  {
    header: "Статус",
    accessorKey: "status",
    cell: (item: Invoice) => (
      <InvoiceStatusDropdown id={item.id} status={item.status} />
    ),
  },
];

const InvoiceTable = () => {
  const { data: invoices = [], isLoading, error, refetch } = useInvoices();
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  if (error) return <div role="alert">Не удалось загрузить счета. <button onClick={() => void refetch()}>Повторить</button></div>;
  return (
    <>
      <DataTable
        data={invoices}
        columns={invoiceColumns}
        keyField="id"
        searchable={true}
        onRowClick={(item) => {
          setSelectedInvoice(item as Invoice);
          setPreviewOpen(true);
        }}
        className={isLoading ? "opacity-40 pointer-events-none" : ""}
      />
      <InvoicePreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        invoice={selectedInvoice}
      />
    </>
  );
};

export default InvoiceTable;
