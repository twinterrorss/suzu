import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { PlusCircle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {useCollection} from '@/hooks/useCollection';
import type {InventoryItem} from '@/pages/Inventory';

const AddItemDialog = ({ children }: { children: React.ReactNode }) => {
  const [,saveItems]=useCollection<InventoryItem>('inventory');
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    code: '',
    name: '',
    category: '',
    quantity: '',
    price: '',
    description: '',
  });
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.code || !formData.name || !formData.category || !formData.quantity || !formData.price) {
      toast({
        title: "Ошибка",
        description: "Пожалуйста, заполните обязательные поля",
        variant: "destructive",
      });
      return;
    }

    const quantity=Number(formData.quantity),price=Number(formData.price);
    if(!Number.isFinite(quantity)||!Number.isFinite(price)||quantity<0||price<0){toast({title:'Проверьте количество и цену',variant:'destructive'});return;}
    if(!(await saveItems(rows=>{
      if(rows.some(row=>row.code===formData.code.trim()))throw new Error('Код товара уже существует');
      return [...rows,{...formData,id:crypto.randomUUID(),quantity,price,value:quantity*price,color:'',status:quantity===0?'Нет в наличии':quantity<=5?'Мало':'В наличии'}];
    })))return;

    toast({
      title: "Товар добавлен",
      description: `Товар ${formData.name} успешно добавлен`,
    });

    setFormData({
      code: '',
      name: '',
      category: '',
      quantity: '',
      price: '',
      description: '',
    });
    setOpen(false);
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {children}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[600px] max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Добавить новый товар</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="code" className="block text-sm font-medium">Код товара *</Label>
              <Input
                id="code"
                placeholder="Уникальный код товара"
                value={formData.code}
                onChange={(e) => handleInputChange('code', e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="name" className="block text-sm font-medium">Наименование *</Label>
              <Input
                id="name"
                placeholder="Наименование товара"
                value={formData.name}
                onChange={(e) => handleInputChange('name', e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="category" className="block text-sm font-medium">Категория *</label>
              <input
                id="category"
                placeholder="Категория (например: Ламинат)"
                className="min-w-[120px] max-w-xs px-3 py-2 border rounded"
                value={formData.category}
                onChange={(e) => handleInputChange('category', e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="quantity" className="block text-sm font-medium">Количество *</Label>
                <Input
                  id="quantity"
                  type="number"
                  placeholder="0"
                  value={formData.quantity}
                  onChange={(e) => handleInputChange('quantity', e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="price" className="block text-sm font-medium">Цена *</Label>
                <Input
                  id="price"
                  type="number"
                  placeholder="0.00"
                  value={formData.price}
                  onChange={(e) => handleInputChange('price', e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description" className="block text-sm font-medium">Описание</Label>
              <Textarea
                id="description"
                placeholder="Описание товара"
                value={formData.description}
                onChange={(e) => handleInputChange('description', e.target.value)}
                rows={3}
              />
            </div>
          </div>
          <div className="flex justify-end space-x-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Отмена
            </Button>
            <Button type="submit">
              <PlusCircle className="h-4 w-4 mr-2" />
              Добавить
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AddItemDialog;
