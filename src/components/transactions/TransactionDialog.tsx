import type {Transaction} from '@/hooks/useTransactionsLogic';

import React from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// Category options used in other sections for consistency
const CATEGORY_OPTIONS = [
  "Продажи",
  "Аренда",
  "Оборудование",
  "Программное обеспечение",
  "Услуги",
  "Зарплаты",
  "Коммунальные услуги",
  "Маркетинг",
  "Образование"
];

interface TransactionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formData: Partial<Transaction>;
  setFormData: React.Dispatch<React.SetStateAction<Partial<Transaction>>>;
  onSave: () => void;
  isEdit: boolean;
}

const TransactionDialog: React.FC<TransactionDialogProps> = ({
  open,
  onOpenChange,
  formData,
  setFormData,
  onSave,
  isEdit
}) => {
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: name === "amount" ? parseFloat(value) : value });
  };

  const handleSelectChange = (name: string, value: string) => {
    setFormData({ ...formData, [name]: value });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Редактирование операции" : "Новая операция"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <Label htmlFor="description">Описание *</Label>
              <Input
                id="description"
                name="description"
                value={formData.description}
                onChange={handleInputChange}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="category">Категория *</Label>
              <Select
                value={formData.category}
                onValueChange={(value) => handleSelectChange("category", value)}
              >
                <SelectTrigger id="category" className="mt-1">
                  <SelectValue placeholder="Выберите категорию" />
                </SelectTrigger>
                <SelectContent>
                  {/* A category from elsewhere (e.g. transferred from 1C) stays selectable. */}
                  {(formData.category && !CATEGORY_OPTIONS.includes(formData.category) ? [formData.category, ...CATEGORY_OPTIONS] : CATEGORY_OPTIONS).map(option => (
                    <SelectItem value={option} key={option}>{option}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="date">Дата *</Label>
              <Input
                id="date"
                name="date"
                type="date"
                value={formData.date}
                onChange={handleInputChange}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="type">Тип *</Label>
              <Select
                value={formData.type}
                onValueChange={(value) => handleSelectChange("type", value)}
              >
                <SelectTrigger id="type" className="mt-1">
                  <SelectValue placeholder="Выберите тип" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="income">Доход</SelectItem>
                  <SelectItem value="expense">Расход</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="amount">Сумма *</Label>
              <Input
                id="amount"
                name="amount"
                type="number"
                value={formData.amount?.toString()}
                onChange={handleInputChange}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="reference">Ссылка</Label>
              <Input
                id="reference"
                name="reference"
                value={formData.reference}
                onChange={handleInputChange}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="paymentMethod">Способ оплаты</Label>
              <Select
                value={formData.paymentMethod}
                onValueChange={(value) => handleSelectChange("paymentMethod", value)}
              >
                <SelectTrigger id="paymentMethod" className="mt-1">
                  <SelectValue placeholder="Выберите способ" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Банковский перевод">Банковский перевод</SelectItem>
                  <SelectItem value="Наличные">Наличные</SelectItem>
                  <SelectItem value="Кредитная карта">Кредитная карта</SelectItem>
                  <SelectItem value="Дебетовая карта">Дебетовая карта</SelectItem>
                  <SelectItem value="Мобильный платеж">Мобильный платеж</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button onClick={onSave}>
            {isEdit ? "Обновить операцию" : "Добавить операцию"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default TransactionDialog;
