import { useCollection } from '@/hooks/useCollection';
import { contractLabel, linkableContracts, type Contract, type ContractDirection } from '@/utils/contracts';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const NONE = 'none';

interface Props {
  id: string;
  direction: ContractDirection;
  value: string | undefined;
  onChange: (contractId: string | undefined, contract: Contract | undefined) => void;
  /** Contracts with this counterparty are listed first. */
  counterparty?: string;
}

/** Optional link of a sale or an expense to an active contract. */
export default function ContractSelect({ id, direction, value, onChange, counterparty }: Props) {
  const [contracts] = useCollection<Contract>('contracts');
  const name = counterparty?.trim().toLocaleLowerCase('ru');
  const options = linkableContracts(contracts, direction, value)
    .sort((a, b) => Number(b.counterparty.toLocaleLowerCase('ru') === name) - Number(a.counterparty.toLocaleLowerCase('ru') === name));
  const current = value ? contracts.find(c => c.id === value) : undefined;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Договор</Label>
      <Select value={value ?? NONE} onValueChange={next => next === NONE ? onChange(undefined, undefined) : onChange(next, contracts.find(c => c.id === next))}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Без договора</SelectItem>
          {value && !current && <SelectItem value={value}>Договор удалён</SelectItem>}
          {options.map(c => <SelectItem key={c.id} value={c.id}>{contractLabel(c)}</SelectItem>)}
        </SelectContent>
      </Select>
      {!options.length && !value && <p className="text-xs text-muted-foreground">Нет действующих договоров {direction === 'sale' ? 'с покупателями' : 'с поставщиками'}.</p>}
    </div>
  );
}
