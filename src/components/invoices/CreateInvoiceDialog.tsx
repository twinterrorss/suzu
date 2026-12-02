import { track, trackFailure, trackRecord, paidOrPending, yesNo } from "@/lib/analytics";
import { useDemoMode } from '@/contexts/demo';
import { errorMessage } from '@/lib/errors';
import { toast } from 'sonner';
import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ClientSelector from "@/components/clients/ClientSelector";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import VatRateSelect from "@/components/tax/VatRateSelect";
import { defaultVatRate, vatFromGross, vatRateError, type VatRate } from "@/utils/vat";

interface Props {
  open: boolean;
  onOpenChange?: (open: boolean) => void;
}

const STATUS_OPTIONS = ["Не оплачен", "Оплачен"];

const CreateInvoiceDialog: React.FC<Props> = ({ open, onOpenChange }) => {
  const [clientName, setClientName] = useState("");
  const [amount, setAmount] = useState("");
  const [number, setNumber] = useState("");
  const [date, setDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [status, setStatus] = useState(STATUS_OPTIONS[0]);
  const [loading, setLoading] = useState(false);

  const queryClient = useQueryClient();
  const { isDemo } = useDemoMode();
  const { session, profile } = useAuth();
  const vatPayer = Boolean(profile?.vat_payer);
  const [vatRate, setVatRate] = useState<VatRate>(defaultVatRate(vatPayer));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (isDemo) { toast.info('В демо-режиме изменения не сохраняются'); return; }
    if (!session?.user) { toast.error('Войдите в аккаунт'); return; }
    if (!clientName.trim() || !Number.isFinite(Number(amount)) || Number(amount) <= 0) { toast.error('Укажите клиента и положительную сумму'); return; }
    if (dueDate && dueDate < (date || new Date().toISOString().slice(0,10))) { toast.error('Срок оплаты не может быть раньше даты счёта'); return; }
    const invoiceDate = date || new Date().toISOString().slice(0, 10);
    const effectiveRate: VatRate = vatPayer ? vatRate : 'none';
    const rateError = vatRateError(effectiveRate, Number(invoiceDate.slice(0, 4)));
    if (rateError) { toast.error(rateError); return; }
    setLoading(true);

    try {
    const { error } = await supabase.from("invoices").insert({
      user_id: session.user.id,
      client: clientName,
      amount: Number(amount),
      number: number || `СЧ-${new Date().getTime()}`,
      date: invoiceDate,
      due_date: dueDate || null,
      status: status,
      vat_rate: effectiveRate,
      vat_amount: vatFromGross(Number(amount), effectiveRate),
    });
    if (error) throw error;
    track('invoice_created', { status: paidOrPending(status), vat: effectiveRate, with_due_date: yesNo(dueDate) });
    trackRecord('invoices', 'created');
    setClientName("");
    setAmount("");
    setNumber("");
    setDate("");
    setDueDate("");
    setStatus(STATUS_OPTIONS[0]);
    setVatRate(defaultVatRate(vatPayer));
    if (onOpenChange) {
      onOpenChange(false);
    }
    await queryClient.invalidateQueries({ queryKey: ["invoices", session.user.id] });
    toast.success("Счёт создан");
    } catch(error) { trackFailure(error, 'invoice'); toast.error(errorMessage(error)); } finally { setLoading(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Создать счет</DialogTitle>
          <DialogDescription>
            Заполните данные для выставления счета на оплату (Счет на оплату)
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <Label htmlFor="number">Номер счета</Label>
            <Input
              id="number"
              placeholder="СЧ-2024-01"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
            />
          </div>
          <ClientSelector
            value={clientName}
            onChange={setClientName}
            label="Клиент"
            placeholder="Начните вводить имя или БИН/ИИН клиента"
            required
          />
          <div className="space-y-2">
            <Label htmlFor="amount">Сумма (₸)</Label>
            <Input
              id="amount"
              type="number"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <VatRateSelect
            id="invoiceVatRate"
            value={vatPayer ? vatRate : 'none'}
            onChange={setVatRate}
            amount={Number(amount) || undefined}
            restrictToPayer
            vatPayer={vatPayer}
          />
          <div className="space-y-2">
            <Label htmlFor="date">Дата</Label>
            <Input
              id="date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="dueDate">Срок оплаты</Label>
            <Input
              id="dueDate"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="status">Статус оплаты</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger id="status">
                <SelectValue />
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
          <div className="flex gap-2 justify-end">
            <Button
              variant="outline"
              type="button"
              onClick={() => onOpenChange && onOpenChange(false)}
              disabled={loading}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Создание..." : "Создать"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateInvoiceDialog;
