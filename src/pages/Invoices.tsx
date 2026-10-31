
import React, { useState } from "react";
import PageContainer from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import CreateInvoiceDialog from "@/components/invoices/CreateInvoiceDialog";
import InvoiceTable from "@/components/invoices/InvoiceTable";
import { Plus } from "lucide-react";

const Invoices = () => {
  const [open, setOpen] = useState(false);

  return (
    <PageContainer>
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Счета</h1>
          <div className="h-1 w-32 bg-primary mt-2"></div>
        </div>
        <Button onClick={() => setOpen(true)} className="flex items-center gap-2">
          <Plus className="h-4 w-4" />
          <span>Создать счет</span>
        </Button>
      </div>
      <InvoiceTable />
      <CreateInvoiceDialog open={open} onOpenChange={setOpen} />
    </PageContainer>
  );
};
export default Invoices;
