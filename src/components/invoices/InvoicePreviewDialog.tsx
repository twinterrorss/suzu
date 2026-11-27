
import React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Invoice } from "@/hooks/useInvoicesLogic";
import { useAuth } from "@/contexts/auth";
import { requisitesLines } from "@/lib/companyRequisites";
import { VAT_RATE_SHORT, isVatRate } from "@/utils/vat";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
}

const InvoicePreviewDialog: React.FC<Props> = ({ open, onOpenChange, invoice }) => {
  const { profile } = useAuth();
  if (!invoice) return null;
  const seller = requisitesLines(profile);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Счет № {invoice.number}</DialogTitle>
          <DialogDescription>
            Детали счета и информация о платеже
          </DialogDescription>
        </DialogHeader>
        {seller.length > 0 && (
          <div className="space-y-1 rounded-md border p-3 text-sm">
            <div className="font-medium">Поставщик</div>
            {seller.map(([label, value]) => (
              <div key={label}><span className="text-muted-foreground">{label}:</span> {value}</div>
            ))}
          </div>
        )}
        <div className="space-y-1 pt-2">
          <div>
            <span className="font-medium">Клиент:</span> {invoice.client}
          </div>
          <div>
            <span className="font-medium">Дата выставления:</span>{" "}
            {invoice.date}
          </div>
          {invoice.due_date && (
            <div>
              <span className="font-medium">Срок оплаты:</span>{" "}
              {invoice.due_date}
            </div>
          )}
          <div>
            <span className="font-medium">Сумма:</span> {invoice.amount} ₸
          </div>
          {isVatRate(invoice.vat_rate) && (
            <div>
              <span className="font-medium">{invoice.vat_rate === 'none' ? 'Без НДС' : `В том числе НДС ${VAT_RATE_SHORT[invoice.vat_rate]}:`}</span>
              {invoice.vat_rate !== 'none' && <> {invoice.vat_amount} ₸</>}
            </div>
          )}
          <div>
            <span className="font-medium">Статус:</span>{" "}
            <span>{invoice.status}</span>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} variant="outline">
            Закрыть
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default InvoicePreviewDialog;
