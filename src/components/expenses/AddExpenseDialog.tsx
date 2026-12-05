import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import CategorySelector from './CategorySelector';
import VatRateSelect from '@/components/tax/VatRateSelect';
import { useAuth } from '@/contexts/auth';
import ContractSelect from '@/components/contracts/ContractSelect';
import { defaultVatRate, isVatRate, type VatFields, type VatRate } from '@/utils/vat';

interface Expense extends VatFields {
  id: string;
  title: string;
  category: string;
  date: string;
  amount: number;
  status: 'оплачено' | 'ожидание';
  contractId?: string;
  isReturn?: true;
  importVat?: true;
  customsValue?: number;
}

interface Props {
  initial?: Expense | null;
  isOpen: boolean;
  onClose: () => void;
  onAddExpense: (expense: Omit<Expense, 'id' | 'date' | 'vatRate' | 'vatAmount'> & { vatRate: VatRate }) => Promise<boolean>;
}

const AddExpenseDialog: React.FC<Props> = ({ isOpen, onClose, onAddExpense, initial }) => {
  const [newExpense, setNewExpense] = useState<Partial<Expense>>({
    title: '',
    category: '',
    amount: 0,
    status: 'ожидание'
  });

  const [saving, setSaving] = useState(false);
  const { profile } = useAuth();
  const vatPayer = Boolean(profile?.vat_payer);
  useEffect(() => { if(isOpen) setNewExpense(initial ?? {title:'',category:'',amount:0,status:'ожидание',vatRate:defaultVatRate(vatPayer)}); }, [isOpen,initial,vatPayer]);
  const handleSubmit = async () => {
    if (saving || !newExpense.title?.trim() || !newExpense.category || typeof newExpense.amount !== 'number' || !Number.isFinite(newExpense.amount) || newExpense.amount <= 0 || (!newExpense.importVat && !isVatRate(newExpense.vatRate))) return;
    setSaving(true);
    
    const saved = await onAddExpense({
      title: newExpense.title,
      category: newExpense.category,
      amount: newExpense.amount || 0,
      status: newExpense.status || 'ожидание',
      // Import VAT has no rate: the whole amount is VAT (the rate is not stored for it).
      vatRate: newExpense.importVat ? 'none' : newExpense.vatRate!,
      ...(newExpense.importVat ? { importVat: true as const, ...(typeof newExpense.customsValue === 'number' ? { customsValue: newExpense.customsValue } : {}) } : {}),
      ...(newExpense.contractId ? { contractId: newExpense.contractId } : {}),
      ...(newExpense.isReturn ? { isReturn: true as const } : {}),
    });
    
    setSaving(false); if (!saved) return;
    // Reset form
    setNewExpense({
      title: '',
      category: '',
      amount: 0,
      status: 'ожидание'
    });
    
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? "Редактировать расход" : "Добавить расход"}</DialogTitle>
          <DialogDescription>Укажите детали расхода для добавления в систему</DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="title">Название</Label>
            <Input 
              id="title" 
              value={newExpense.title} 
              onChange={(e) => setNewExpense({...newExpense, title: e.target.value})}
              placeholder="Название расхода"
            />
          </div>
          
          <CategorySelector
            value={newExpense.category}
            onChange={(category) => setNewExpense({...newExpense, category})}
          />
          
          <div className="space-y-2">
            <Label htmlFor="amount">Сумма (₸)</Label>
            <Input 
              id="amount" 
              type="number"
              value={newExpense.amount} 
              onChange={(e) => setNewExpense({...newExpense, amount: parseFloat(e.target.value)})}
              placeholder="0"
            />
          </div>
          
          {newExpense.importVat ? (
            <p className="text-sm text-muted-foreground">НДС на импорт: вся сумма — НДС, уплаченный на таможне или за ввоз из ЕАЭС. Он идёт в зачёт (строка 300.00.016), а не в расходы плательщика НДС.</p>
          ) : <VatRateSelect
            id="expenseVatRate"
            label="НДС поставщика"
            value={newExpense.vatRate}
            onChange={(vatRate) => setNewExpense({...newExpense, vatRate})}
            amount={newExpense.amount}
            vatPayer={vatPayer}
          />}
          {!newExpense.importVat && vatPayer && newExpense.vatRate && newExpense.vatRate !== 'none' && newExpense.vatRate !== '0' && (
            <p className="text-xs text-muted-foreground">В зачёт идёт НДС по ЭСФ от поставщика — плательщика НДС, если расход связан с облагаемым оборотом.</p>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={Boolean(newExpense.isReturn)}
              onChange={(e) => setNewExpense({ ...newExpense, isReturn: e.target.checked ? true : undefined })}
            />
            <span>Возврат поставщику<span className="block text-muted-foreground">Уменьшает расходы и НДС в зачёт периода возврата; статус «оплачено» — поставщик вернул деньги</span></span>
          </label>
          <ContractSelect
            id="expenseContract"
            direction="purchase"
            value={newExpense.contractId}
            onChange={(contractId) => setNewExpense({...newExpense, contractId})}
          />
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={onClose}>
              Отмена
            </Button>
            <Button onClick={handleSubmit} disabled={saving}>
              Сохранить
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default AddExpenseDialog;
