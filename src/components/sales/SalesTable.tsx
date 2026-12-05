
import React from 'react';
import DataTable from '@/components/ui/DataTable';
import { useNavigate } from 'react-router-dom';
import { Edit, ReceiptText, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Sale } from '@/hooks/useSalesLogic';
import { VAT_RATE_SHORT } from '@/utils/vat';
import { RETURN_BADGE } from '@/lib/returns';

interface SalesTableProps {
  sales: Sale[];
  onEdit: (sale: Sale) => void;
  onDelete: (sale: Sale) => void;
  onView: (sale: Sale) => void;
}

const SalesTable: React.FC<SalesTableProps> = ({
  sales,
  onEdit,
  onDelete,
  onView,
}) => {
  const navigate = useNavigate();
  const saleColumns = [
    {
      header: 'Номер счета',
      accessorKey: 'invoiceNumber' as keyof Sale,
      cell: (sale: Sale) => <span>{sale.invoiceNumber}{sale.openingBalance && <span className="ml-2 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">Долг на начало</span>}{sale.isReturn && <span className={RETURN_BADGE}>Возврат</span>}</span>,
    },
    {
      header: 'Клиент',
      accessorKey: 'client' as keyof Sale,
    },
    {
      header: 'Дата',
      accessorKey: 'date' as keyof Sale,
    },
    {
      header: 'Сумма',
      accessorKey: 'amount' as keyof Sale,
      cell: (sale: Sale) => <span>{sale.isReturn ? '−' : ''}{sale.amount} ₸</span>,
      className: 'text-right'
    },
    {
      header: 'В т.ч. НДС',
      accessorKey: 'vatAmount' as keyof Sale,
      cell: (sale: Sale) => <span className="text-xs">{sale.vatRate ? (sale.vatRate === 'none' ? 'Без НДС' : `${sale.vatAmount} ₸ (${VAT_RATE_SHORT[sale.vatRate]})`) : 'не указан'}</span>,
      className: 'text-right'
    },
    {
      header: 'Статус',
      accessorKey: 'status' as keyof Sale,
      cell: (sale: Sale) => (
        <span className={`px-2 py-1 rounded-full text-xs ${
          sale.status === 'оплачено' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
        }`}>
          {sale.status}
        </span>
      )
    },
    {
      header: 'Способ оплаты',
      accessorKey: 'paymentMethod' as keyof Sale,
      cell: (sale: Sale) => (
        <span className="text-xs">{sale.paymentMethod}</span>
      )
    }
  ];

  const saleActions = [
    {
      label: 'Редактировать',
      onClick: onEdit,
      icon: <Edit className="h-4 w-4" />
    },
    {
      label: 'Выписать ЭСФ',
      onClick: (sale: Sale) => sale.openingBalance
        ? toast.info('Это долг покупателя на начало учёта: счёт-фактура по нему выписан до перехода в Suzu')
        : sale.isReturn
          ? toast.info('По возврату выписывается исправленный или дополнительный ЭСФ к ЭСФ продажи — в ИС ЭСФ')
          : navigate('/esf/new?sale=' + encodeURIComponent(sale.id)),
      icon: <ReceiptText className="h-4 w-4" />
    },
    {
      label: 'Удалить',
      onClick: onDelete,
      icon: <Trash2 className="h-4 w-4" />
    }
  ];

  return (
    <DataTable
      data={sales}
      columns={saleColumns}
      actions={saleActions}
      keyField="id"
      searchable={true}
      onRowClick={onView}
    />
  );
};

export default SalesTable;
