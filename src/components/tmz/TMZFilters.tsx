
import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Filter, X } from 'lucide-react';

interface TMZFilterState {
  category: string;
  status: string;
  stockLevel: string;
  priceFrom: string;
  priceTo: string;
  searchQuery: string;
}

interface TMZFiltersProps {
  filters: TMZFilterState;
  onFiltersChange: (filters: TMZFilterState) => void;
  onClearFilters: () => void;
}

const TMZFilters = ({ filters, onFiltersChange, onClearFilters }: TMZFiltersProps) => {
  const hasActiveFilters = filters.category !== 'all' || 
    filters.status !== 'all' || 
    filters.stockLevel !== 'all' ||
    filters.priceFrom ||
    filters.priceTo ||
    filters.searchQuery;

  const updateFilter = <K extends keyof TMZFilterState>(key: K, value: TMZFilterState[K]) => {
    onFiltersChange({ ...filters, [key]: value });
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="flex items-center gap-2">
          <Filter className="h-4 w-4" />
          Фильтры
          {hasActiveFilters && (
            <span className="ml-1 h-2 w-2 rounded-full bg-blue-600"></span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-4 bg-white border shadow-lg z-50" align="end">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="font-medium">Фильтры</h4>
            {hasActiveFilters && (
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={onClearFilters}
                className="h-8 px-2"
              >
                <X className="h-4 w-4 mr-1" />
                Очистить
              </Button>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <Label className="text-sm font-medium mb-2 block">Категория</Label>
              <Select value={filters.category} onValueChange={(value) => updateFilter('category', value)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Выберите категорию" />
                </SelectTrigger>
                <SelectContent className="bg-white border shadow-lg z-50">
                  <SelectItem value="all">Все категории</SelectItem>
                  <SelectItem value="raw-materials">Сырье</SelectItem>
                  <SelectItem value="semi-finished">Полуфабрикаты</SelectItem>
                  <SelectItem value="finished-goods">Готовая продукция</SelectItem>
                  <SelectItem value="packaging">Упаковка</SelectItem>
                  <SelectItem value="consumables">Расходники</SelectItem>
                  <SelectItem value="spare-parts">Запчасти</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-sm font-medium mb-2 block">Статус</Label>
              <Select value={filters.status} onValueChange={(value) => updateFilter('status', value)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Выберите статус" />
                </SelectTrigger>
                <SelectContent className="bg-white border shadow-lg z-50">
                  <SelectItem value="all">Все статусы</SelectItem>
                  <SelectItem value="active">Активные</SelectItem>
                  <SelectItem value="reserved">Зарезервированные</SelectItem>
                  <SelectItem value="expired">Просроченные</SelectItem>
                  <SelectItem value="damaged">Поврежденные</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-sm font-medium mb-2 block">Уровень запасов</Label>
              <Select value={filters.stockLevel} onValueChange={(value) => updateFilter('stockLevel', value)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Выберите уровень" />
                </SelectTrigger>
                <SelectContent className="bg-white border shadow-lg z-50">
                  <SelectItem value="all">Все уровни</SelectItem>
                  <SelectItem value="high">Высокий (&gt;100)</SelectItem>
                  <SelectItem value="medium">Средний (21-100)</SelectItem>
                  <SelectItem value="low">Низкий (6-20)</SelectItem>
                  <SelectItem value="critical">Критический (≤5)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-sm font-medium mb-2 block">Цена от</Label>
                <Input
                  type="number"
                  placeholder="0"
                  value={filters.priceFrom}
                  onChange={(e) => updateFilter('priceFrom', e.target.value)}
                />
              </div>
              <div>
                <Label className="text-sm font-medium mb-2 block">до</Label>
                <Input
                  type="number"
                  placeholder="∞"
                  value={filters.priceTo}
                  onChange={(e) => updateFilter('priceTo', e.target.value)}
                />
              </div>
            </div>

            <div>
              <Label className="text-sm font-medium mb-2 block">Поиск</Label>
              <Input
                placeholder="Название, артикул, описание..."
                value={filters.searchQuery}
                onChange={(e) => updateFilter('searchQuery', e.target.value)}
                className="w-full"
              />
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default TMZFilters;
