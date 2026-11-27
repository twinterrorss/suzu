
import React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sale } from "@/hooks/useSalesLogic";
import { VAT_RATE_SHORT } from "@/utils/vat";

interface SaleViewDialogProps {
  sale: Sale | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SaleViewDialog: React.FC<SaleViewDialogProps> = ({
  sale,
  open,
  onOpenChange,
}) => {
  if (!sale) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Детали продажи</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-gray-500">Номер счета</label>
              <p className="mt-1 text-sm font-semibold">{sale.invoiceNumber}</p>
            </div>
            <div>
              <label className="text-sm font-medium text-gray-500">Дата</label>
              <p className="mt-1 text-sm">{sale.date}</p>
            </div>
          </div>
          
          <div>
            <label className="text-sm font-medium text-gray-500">Клиент</label>
            <p className="mt-1 text-sm">{sale.client}</p>
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-gray-500">Сумма</label>
              <p className="mt-1 text-lg font-semibold">{sale.amount} ₸</p>
            </div>
            <div>
              <label className="text-sm font-medium text-gray-500">Способ оплаты</label>
              <p className="mt-1 text-sm">{sale.paymentMethod}</p>
            </div>
          </div>

          <div>
            <label className="text-sm font-medium text-gray-500">НДС</label>
            <p className="mt-1 text-sm">{!sale.vatRate ? 'Ставка не указана' : sale.vatRate === 'none' ? 'Без НДС' : `${VAT_RATE_SHORT[sale.vatRate]}, в т.ч. ${sale.vatAmount} ₸`}</p>
          </div>
          
          <div>
            <label className="text-sm font-medium text-gray-500">Статус</label>
            <div className="mt-1">
              <span className={`inline-flex px-2 py-1 rounded-full text-xs ${
                sale.status === 'оплачено' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
              }`}>
                {sale.status}
              </span>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SaleViewDialog;
