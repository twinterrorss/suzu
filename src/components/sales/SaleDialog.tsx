
import React from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sale } from "@/hooks/useSalesLogic";
import ClientSelector from "@/components/clients/ClientSelector";
import VatRateSelect from "@/components/tax/VatRateSelect";
import { useAuth } from "@/contexts/auth";
import ContractSelect from "@/components/contracts/ContractSelect";

const STATUS_OPTIONS: Sale["status"][] = ["оплачено", "ожидание"];
const PAYMENT_METHODS: Sale["paymentMethod"][] = ["Банк", "Наличные"];

interface SaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  saleDraft: Partial<Sale>;
  setSaleDraft: (draft: Partial<Sale>) => void;
  onSave: () => void;
  isEdit: boolean;
}

const SaleDialog: React.FC<SaleDialogProps> = ({
  open,
  onOpenChange,
  saleDraft,
  setSaleDraft,
  onSave,
  isEdit,
}) => {
  const { profile } = useAuth();
  // Helper: get string value for input (always string to fix TS error)
  const amountValue =
    typeof saleDraft.amount === "number" && !isNaN(saleDraft.amount)
      ? String(saleDraft.amount)
      : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Редактировать продажу" : "Добавить новую продажу"}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Отредактируйте данные продажи. Все поля обязательны."
              : "Укажите детали продажи. Все поля обязательны для заполнения."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="invoiceNumber">Номер счета *</Label>
            <Input
              id="invoiceNumber"
              value={saleDraft.invoiceNumber ?? ""}
              onChange={(e) =>
                setSaleDraft({ ...saleDraft, invoiceNumber: e.target.value })
              }
              placeholder="ИНВ-2023-07"
            />
          </div>
          
          <ClientSelector
            value={saleDraft.client ?? ""}
            onChange={(clientName) =>
              setSaleDraft({ ...saleDraft, client: clientName })
            }
            label="Клиент"
            placeholder="Начните вводить имя или БИН/ИИН клиента"
            required
          />
          
          <ContractSelect
            id="saleContract"
            direction="sale"
            value={saleDraft.contractId}
            counterparty={saleDraft.client}
            onChange={(contractId, contract) =>
              setSaleDraft({
                ...saleDraft,
                contractId,
                client: saleDraft.client?.trim() ? saleDraft.client : contract?.counterparty ?? saleDraft.client,
              })
            }
          />

          <div className="space-y-2">
            <Label htmlFor="amount">Сумма (₸) *</Label>
            <Input
              id="amount"
              type="number"
              value={amountValue}
              onChange={(e) => {
                const val = e.target.value;
                setSaleDraft({
                  ...saleDraft,
                  amount: val === "" ? undefined : Number(val),
                });
              }}
              placeholder="0"
              min={0}
              inputMode="decimal"
              step="any"
            />
          </div>
          <VatRateSelect
            id="saleVatRate"
            label="НДС *"
            value={saleDraft.vatRate}
            onChange={(vatRate) => setSaleDraft({ ...saleDraft, vatRate })}
            amount={saleDraft.amount}
            restrictToPayer
            vatPayer={Boolean(profile?.vat_payer)}
          />
          <div className="space-y-2">
            <Label htmlFor="date">Дата *</Label>
            <Input
              id="date"
              type="text"
              value={saleDraft.date ?? ""}
              onChange={(e) =>
                setSaleDraft({ ...saleDraft, date: e.target.value })
              }
              placeholder="10.06.2024"
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={Boolean(saleDraft.isReturn)}
              onChange={(e) => setSaleDraft({ ...saleDraft, isReturn: e.target.checked ? true : undefined })}
            />
            <span>Возврат от покупателя<span className="block text-muted-foreground">Уменьшает доход и НДС периода возврата; статус «оплачено» — деньги покупателю вернули</span></span>
          </label>
          <div className="space-y-2">
            <Label htmlFor="status">Статус *</Label>
            <Select
              value={saleDraft.status ?? ""}
              onValueChange={(value) =>
                setSaleDraft({
                  ...saleDraft,
                  status: value as Sale["status"],
                })
              }
            >
              <SelectTrigger id="status">
                <SelectValue placeholder="Выберите статус" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((option) => (
                  <SelectItem value={option} key={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="paymentMethod">Способ оплаты *</Label>
            <Select
              value={saleDraft.paymentMethod ?? ""}
              onValueChange={(value) =>
                setSaleDraft({
                  ...saleDraft,
                  paymentMethod: value as Sale["paymentMethod"],
                })
              }
            >
              <SelectTrigger id="paymentMethod">
                <SelectValue placeholder="Выберите способ оплаты" />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((method) => (
                  <SelectItem value={method} key={method}>
                    {method}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button onClick={onSave}>
            {isEdit ? "Сохранить изменения" : "Добавить"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default SaleDialog;
