import {parseBusinessDate} from '@/utils/dates';
import { track, countOf, paidOrPending, yesNo } from '@/lib/analytics';
import { useCollection } from '@/hooks/useCollection';

import { useState, useMemo } from 'react';
import { toast } from 'sonner';
import { parse } from 'date-fns';
import { useAuth } from '@/contexts/auth';
import { defaultVatRate, isVatRate, vatRateError, withVat, type VatFields } from '@/utils/vat';

export interface Sale extends VatFields {
  id: string;
  invoiceNumber: string;
  client: string;
  date: string;
  amount: number;
  status: 'оплачено' | 'ожидание';
  paymentMethod: 'Банк' | 'Наличные';
  /** Optional link to a contract with a buyer. */
  contractId?: string;
  /** A buyer's debt on the day accounting started in Suzu (transferred from 1C): not income of the period. */
  openingBalance?: true;
  /** Reference of the 1C document the record was transferred from. */
  source1c?: string;
  /** Goods returned by the buyer: reduces income and VAT (see lib/returns). */
  isReturn?: true;
}

/** An unticked «Возврат» leaves no flag on the record. */
const withoutFalseReturn = (sale: Sale): Sale => { if (sale.isReturn) return sale; const { isReturn: _drop, ...rest } = sale; void _drop; return rest; };

const defaultPaymentMethod: Sale['paymentMethod'] = "Банк";
const defaultStatus: Sale['status'] = "ожидание";

const parseRuDate = parseBusinessDate;

const mockSales: Sale[] = [
  { id: 'sale-001', invoiceNumber: 'ИНВ-2023-01', client: 'ТОО "Технологические Решения"', date: '10.05.2023', amount: 3450, status: 'оплачено', paymentMethod: "Банк" },
  { id: 'sale-002', invoiceNumber: 'ИНВ-2023-02', client: 'ТОО "Глобальные Инновации"', date: '15.05.2023', amount: 2800, status: 'ожидание', paymentMethod: "Банк" },
  { id: 'sale-003', invoiceNumber: 'ИНВ-2023-03', client: 'ТОО "Акме Корпорация"', date: '20.05.2023', amount: 1950, status: 'оплачено', paymentMethod: "Наличные" },
  { id: 'sale-004', invoiceNumber: 'ИНВ-2023-04', client: 'ТОО "КазТелеком"', date: '22.05.2023', amount: 3200, status: 'оплачено', paymentMethod: "Банк" },
  { id: 'sale-005', invoiceNumber: 'ИНВ-2023-05', client: 'ТОО "Алтын Групп"', date: '25.05.2023', amount: 4500, status: 'ожидание', paymentMethod: "Наличные" },
  { id: 'sale-006', invoiceNumber: 'ИНВ-2023-06', client: 'ТОО "Нур-Транс"', date: '28.05.2023', amount: 1850, status: 'оплачено', paymentMethod: "Банк" },
];

export function useSalesLogic() {
  const [allSales, setAllSales, query] = useCollection<Sale>('sales', mockSales);
  const { profile } = useAuth();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [viewingSale, setViewingSale] = useState<Sale | null>(null);
  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [saleDraft, setSaleDraft] = useState<Partial<Sale>>({});
  const [dateRange, setDateRange] = useState<{ from: Date | undefined; to: Date | undefined }>({ from: undefined, to: undefined });
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const sales = useMemo(() => {
    if (!dateRange.from && !dateRange.to) {
      return allSales;
    }
    return allSales.filter(sale => {
      const saleDate = parseRuDate(sale.date);
      if (dateRange.from && dateRange.to) {
        return saleDate >= new Date(new Date(dateRange.from).setHours(0,0,0,0)) && saleDate <= new Date(new Date(dateRange.to).setHours(23,59,59,999));
      }
      if (dateRange.from) {
        return saleDate >= new Date(new Date(dateRange.from).setHours(0,0,0,0));
      }
      if (dateRange.to) {
        return saleDate <= new Date(new Date(dateRange.to).setHours(23,59,59,999));
      }
      return true;
    });
  }, [allSales, dateRange]);

  const isEditing = Boolean(editingSale);

  const openAddDialog = () => {
    setEditingSale(null);
    setSaleDraft({
      invoiceNumber: '',
      client: '',
      amount: 0,
      date: new Date().toLocaleDateString('ru-RU'),
      status: defaultStatus,
      paymentMethod: defaultPaymentMethod,
      vatRate: defaultVatRate(profile?.vat_payer),
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (
      !saleDraft.invoiceNumber?.trim() ||
      !saleDraft.client?.trim() ||
      (!Number.isFinite(Number(saleDraft.amount)) || Number(saleDraft.amount) <= 0) ||
      !saleDraft.status ||
      !saleDraft.paymentMethod
    ) {
      toast.error('Пожалуйста, заполните все обязательные поля');
      return;
    }
    if (!isVatRate(saleDraft.vatRate)) { toast.error('Выберите ставку НДС'); return; }
    const vatRate = saleDraft.vatRate;
    const saleYear = parseRuDate(saleDraft.date ?? '').getFullYear();
    const rateError = vatRateError(vatRate, saleYear);
    if (rateError) { toast.error(rateError); return; }

    if (isEditing && editingSale) {
      if (!(await setAllSales(sales =>
        sales.map(sale => sale.id === editingSale.id ? withoutFalseReturn(withVat({
          ...editingSale,
          ...saleDraft,
          amount: Number(saleDraft.amount),
        } as Sale, vatRate)) : sale
      )))) return false;
      toast.success('Продажа успешно обновлена');
    } else {
      const nextInvoiceNumber = saleDraft.invoiceNumber || `ИНВ-2023-${String(allSales.length + 1).padStart(2, '0')}`;
      const saleToAdd: Sale = withVat({
        id: crypto.randomUUID(),
        invoiceNumber: nextInvoiceNumber,
        client: saleDraft.client!,
        date: saleDraft.date || new Date().toLocaleDateString('ru-RU'),
        amount: Number(saleDraft.amount),
        status: saleDraft.status as Sale['status'],
        paymentMethod: saleDraft.paymentMethod as Sale['paymentMethod'],
        ...(saleDraft.contractId ? { contractId: saleDraft.contractId } : {}),
        ...(saleDraft.isReturn ? { isReturn: true as const } : {}),
      }, vatRate);
      if (!(await setAllSales(sales => [saleToAdd, ...sales]))) return false;
      track('sale_created', { status: paidOrPending(saleToAdd.status), payment: saleToAdd.paymentMethod === 'Наличные' ? 'cash' : 'bank', vat: vatRate, with_contract: yesNo(saleToAdd.contractId), total: countOf(allSales.length + 1) });
      toast.success('Продажа успешно добавлена');
    }
    setDialogOpen(false);
    setEditingSale(null);
    setSaleDraft({});
  };

  const handleEditClick = (sale: Sale) => {
    setEditingSale(sale);
    setSaleDraft({ ...sale });
    setDialogOpen(true);
  };

  const handleDeleteSale = async (sale: Sale) => {
    if (!(await setAllSales(sales => sales.filter(s => s.id !== sale.id)))) return false;
    toast.success('Продажа успешно удалена');
  };

  const handleViewSale = (sale: Sale) => {
    setViewingSale(sale);
    setViewDialogOpen(true);
  };

  return {
    sales,
    query,
    dialogOpen,
    setDialogOpen,
    editingSale,
    viewingSale,
    viewDialogOpen,
    setViewDialogOpen,
    saleDraft,
    setSaleDraft,
    isEditing,
    dateRange,
    setDateRange,
    isCalendarOpen,
    setIsCalendarOpen,
    openAddDialog,
    handleSave,
    handleEditClick,
    handleDeleteSale,
    handleViewSale,
  };
}
