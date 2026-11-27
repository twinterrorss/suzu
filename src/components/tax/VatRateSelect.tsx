import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { VAT_RATES, VAT_RATE_LABELS, formatMoney, vatFromGross, type VatRate } from '@/utils/vat';

interface Props {
  id: string;
  value: VatRate | undefined;
  onChange: (rate: VatRate) => void;
  /** Gross amount including VAT, to show the VAT part. */
  amount: number | undefined;
  /** For sales and invoices: only a VAT payer may charge VAT. Expenses record the supplier's VAT. */
  restrictToPayer?: boolean;
  vatPayer: boolean;
  label?: string;
}

const VatRateSelect = ({ id, value, onChange, amount, restrictToPayer = false, vatPayer, label = 'НДС' }: Props) => {
  const locked = restrictToPayer && !vatPayer;
  let vat: number | null = null;
  try { if (value && typeof amount === 'number' && amount > 0) vat = vatFromGross(amount, value); } catch { vat = null; }
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value ?? ''} onValueChange={next => onChange(next as VatRate)}>
        <SelectTrigger id={id}><SelectValue placeholder="Выберите ставку НДС" /></SelectTrigger>
        <SelectContent>
          {VAT_RATES.map(rate => (
            <SelectItem key={rate} value={rate} disabled={locked && rate !== 'none'}>{VAT_RATE_LABELS[rate]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {locked && <p className="text-xs text-muted-foreground">Компания не стоит на учёте по НДС, поэтому НДС не начисляется.</p>}
      {vat !== null && value !== 'none' && <p className="text-xs text-muted-foreground" data-testid={id + '-amount'}>Сумма включает НДС: {formatMoney(vat)}</p>}
    </div>
  );
};

export default VatRateSelect;
