
import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Filter, X, ArrowUpDown } from 'lucide-react';

interface InventoryFilterState {
  category: string;
  status: string;
  priceFrom: string;
  priceTo: string;
  quantityFrom: string;
  quantityTo: string;
  searchQuery: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
}

interface InventoryFiltersProps {
  filters: InventoryFilterState;
  onFiltersChange: (filters: InventoryFilterState) => void;
  onClearFilters: () => void;
}

const InventoryFilters = ({ filters, onFiltersChange, onClearFilters }: InventoryFiltersProps) => {
  const hasActiveFilters = filters.category !== 'all' || 
    filters.status !== 'all' || 
    filters.priceFrom ||
    filters.priceTo ||
    filters.quantityFrom ||
    filters.quantityTo ||
    filters.searchQuery ||
    filters.sortBy !== 'name';

  const updateFilter = <K extends keyof InventoryFilterState>(key: K, value: InventoryFilterState[K]) => {
    onFiltersChange({ ...filters, [key]: value });
  };

  const toggleSortOrder = () => {
    updateFilter('sortOrder', filters.sortOrder === 'asc' ? 'desc' : 'asc');
  };

  return (
    <div className="flex gap-2">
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
                    <SelectItem value="electronics">Электроника</SelectItem>
                    <SelectItem value="furniture">Мебель</SelectItem>
                    <SelectItem value="supplies">Канцтовары</SelectItem>
                    <SelectItem value="equipment">Оборудование</SelectItem>
                    <SelectItem value="materials">Материалы</SelectItem>
                    <SelectItem value="other">Прочее</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-sm font-medium mb-2 block">Статус наличия</Label>
                <Select value={filters.status} onValueChange={(value) => updateFilter('status', value)}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Выберите статус" />
                  </SelectTrigger>
                  <SelectContent className="bg-white border shadow-lg z-50">
                    <SelectItem value="all">Все статусы</SelectItem>
                    <SelectItem value="in-stock">В наличии</SelectItem>
                    <SelectItem value="low-stock">Мало</SelectItem>
                    <SelectItem value="out-of-stock">Нет в наличии</SelectItem>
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

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-sm font-medium mb-2 block">Кол-во от</Label>
                  <Input
                    type="number"
                    placeholder="0"
                    value={filters.quantityFrom}
                    onChange={(e) => updateFilter('quantityFrom', e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium mb-2 block">до</Label>
                  <Input
                    type="number"
                    placeholder="∞"
                    value={filters.quantityTo}
                    onChange={(e) => updateFilter('quantityTo', e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label className="text-sm font-medium mb-2 block">Поиск</Label>
                <Input
                  placeholder="Название, код, описание..."
                  value={filters.searchQuery}
                  onChange={(e) => updateFilter('searchQuery', e.target.value)}
                  className="w-full"
                />
              </div>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="flex items-center gap-2">
            <ArrowUpDown className="h-4 w-4" />
            Сортировать
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-60 p-4 bg-white border shadow-lg z-50" align="end">
          <div className="space-y-4">
            <h4 className="font-medium">Сортировка</h4>
            
            <div>
              <Label className="text-sm font-medium mb-2 block">Сортировать по</Label>
              <Select value={filters.sortBy} onValueChange={(value) => updateFilter('sortBy', value)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white border shadow-lg z-50">
                  <SelectItem value="name">Названию</SelectItem>
                  <SelectItem value="price">Цене</SelectItem>
                  <SelectItem value="quantity">Количеству</SelectItem>
                  <SelectItem value="category">Категории</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button 
              variant="outline" 
              onClick={toggleSortOrder}
              className="w-full flex items-center gap-2"
            >
              <ArrowUpDown className="h-4 w-4" />
              {filters.sortOrder === 'asc' ? 'По возрастанию' : 'По убыванию'}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
};

export default InventoryFilters;
