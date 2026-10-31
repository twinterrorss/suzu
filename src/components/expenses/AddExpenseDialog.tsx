import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import CategorySelector from './CategorySelector';

interface Expense {
  id: string;
  title: string;
  category: string;
  date: string;
  amount: number;
  status: 'оплачено' | 'ожидание';
}

interface Props {
  initial?: Expense | null;
  isOpen: boolean;
  onClose: () => void;
  onAddExpense: (expense: Omit<Expense, 'id' | 'date'>) => Promise<boolean>;
}

const AddExpenseDialog: React.FC<Props> = ({ isOpen, onClose, onAddExpense, initial }) => {
  const [newExpense, setNewExpense] = useState<Partial<Expense>>({
    title: '',
    category: '',
    amount: 0,
    status: 'ожидание'
  });

  const [saving, setSaving] = useState(false);
  useEffect(() => { if(isOpen) setNewExpense(initial ?? {title:'',category:'',amount:0,status:'ожидание'}); }, [isOpen,initial]);
  const handleSubmit = async () => {
    if (saving || !newExpense.title?.trim() || !newExpense.category || typeof newExpense.amount !== 'number' || !Number.isFinite(newExpense.amount) || newExpense.amount <= 0) return;
    setSaving(true);
    
    const saved = await onAddExpense({
      title: newExpense.title,
      category: newExpense.category,
      amount: newExpense.amount || 0,
      status: newExpense.status || 'ожидание'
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
      <DialogContent>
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
