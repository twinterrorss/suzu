import { useCollection } from '@/hooks/useCollection';
import React, { useState } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import DashboardCard from '@/components/dashboard/DashboardCard';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PlusCircle, Search, Edit, Trash, Package, FileText, ArrowUpDown } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { useDemoMode, useDemoSaveBlocker } from "@/contexts/demo";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { downloadCsv, printTable } from '@/utils/exportData';

export interface InventoryItem {
  id: string;
  code: string;
  name: string;
  category: string;
  quantity: number;
  price: number;
  value: number;
  color: string;
  status: 'В наличии' | 'Мало' | 'Нет в наличии';
}

function groupItemsByCategory(items: InventoryItem[]) {
  const map = new Map<string, InventoryItem[]>();
  items.forEach(item => {
    const group = map.get(item.category) ?? [];
    group.push(item);
    map.set(item.category, group);
  });
  return [...map.entries()].sort(([first], [second]) => first.localeCompare(second, 'ru'));
}

const sortOptions = [
  { value: 'code', label: 'Код: по возрастанию' },
  { value: 'name', label: 'Название: А–Я' },
  { value: 'name-desc', label: 'Название: Я–А' },
  { value: 'quantity', label: 'Количество: сначала меньше' },
  { value: 'quantity-desc', label: 'Количество: сначала больше' },
  { value: 'value-desc', label: 'Стоимость: сначала больше' },
] as const;
type InventorySort = typeof sortOptions[number]['value'];

const demoItems: InventoryItem[] = [
  { id: "61", code: "LAM-01", name: "Ламинат Дуб", category: "Ламинат", quantity: 12, price: 3500, value: 42000, color: "Светлый дуб", status: "В наличии" },
  { id: "62", code: "LAM-02", name: "Ламинат Ясень", category: "Ламинат", quantity: 6, price: 3900, value: 23400, color: "Ясень", status: "Мало" },
  { id: "63", code: "LAM-03", name: "Ламинат Венге", category: "Ламинат", quantity: 0, price: 4200, value: 0, color: "Венге", status: "Нет в наличии" },
  { id: "64", code: "СТ-01", name: "Стол ученический", category: "Мебель", quantity: 9, price: 12000, value: 108000, color: "Бук", status: "В наличии" },
  { id: "65", code: "СТ-02", name: "Стул ученический", category: "Мебель", quantity: 2, price: 6000, value: 12000, color: "Серый", status: "Мало" }
];

const initialItems: InventoryItem[] = [
  {
    id: '1',
    code: 'PR-001',
    name: 'Офисный стол',
    category: 'Мебель',
    quantity: 15,
    price: 45000,
    value: 675000,
    color: 'Коричневый',
    status: 'В наличии'
  },
  {
    id: '2',
    code: 'PR-002',
    name: 'Офисный стул',
    category: 'Мебель',
    quantity: 25,
    price: 25000,
    value: 625000,
    color: 'Черный',
    status: 'В наличии'
  },
  {
    id: '3',
    code: 'PR-003',
    name: 'Монитор 24"',
    category: 'Электроника',
    quantity: 8,
    price: 75000,
    value: 600000,
    color: 'Черный',
    status: 'В наличии'
  },
  {
    id: '4',
    code: 'PR-004',
    name: 'Клавиатура',
    category: 'Электроника',
    quantity: 3,
    price: 15000,
    value: 45000,
    color: 'Черный',
    status: 'Мало'
  },
  {
    id: '5',
    code: 'PR-005',
    name: 'Принтер',
    category: 'Электроника',
    quantity: 0,
    price: 120000,
    value: 0,
    color: 'Белый',
    status: 'Нет в наличии'
  }
];

const Inventory = () => {
  const { isDemo } = useDemoMode();
  // State for live mode
  const [items, setItems, inventoryQuery] = useCollection<InventoryItem>('inventory', demoItems);
  // Make in-memory state immutable in demo mode (no mutating functions will update demo)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<InventorySort>('code');
  const [newItem, setNewItem] = useState({
    code: '',
    name: '',
    category: '',
    quantity: 0,
    price: 0,
    color: ''
  });
  const [itemToDelete, setItemToDelete] = useState<InventoryItem | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const blockSave = useDemoSaveBlocker();

  const handleAddItemLogic = async () => {
    // Validation
    if (!newItem.code || !newItem.name || !newItem.category || !Number.isFinite(newItem.quantity) || !Number.isFinite(newItem.price) || newItem.quantity < 0 || newItem.price <= 0) {
      toast.error('Пожалуйста, заполните все обязательные поля');
      return;
    }

    const value = newItem.quantity * newItem.price;
    let status: 'В наличии' | 'Мало' | 'Нет в наличии' = 'В наличии';
    
    if (newItem.quantity === 0) {
      status = 'Нет в наличии';
    } else if (newItem.quantity <= 5) {
      status = 'Мало';
    }

    const newInventoryItem: InventoryItem = {
      id: editingId ?? crypto.randomUUID(),
      code: newItem.code,
      name: newItem.name,
      category: newItem.category,
      quantity: newItem.quantity,
      price: newItem.price,
      value,
      color: newItem.color || 'Не указан',
      status
    };

    // Prevent changes to the demo dataset
    if (isDemo) {
      toast.info("В демо-режиме изменения не сохраняются");
      setIsAddDialogOpen(false);
      setNewItem({
        code: '',
        name: '',
        category: '',
        quantity: 0,
        price: 0,
        color: ''
      });
      return;
    }

    if (!(await setItems(rows => editingId ? rows.map(row => row.id === editingId ? newInventoryItem : row) : [...rows, newInventoryItem]))) return false;
    setEditingId(null);
    setIsAddDialogOpen(false);
    toast.success('Товар успешно добавлен в инвентарь');
    setNewItem({
      code: '',
      name: '',
      category: '',
      quantity: 0,
      price: 0,
      color: ''
    });
  };

  const handleAddItem = blockSave(handleAddItemLogic);

  const search = searchTerm.trim().toLocaleLowerCase('ru');
  const filteredItems = items.filter(item =>
    item.name.toLocaleLowerCase('ru').includes(search) ||
    item.code.toLocaleLowerCase('ru').includes(search) ||
    item.category.toLocaleLowerCase('ru').includes(search)
  );
  const compareItems = (first: InventoryItem, second: InventoryItem) => {
    const byCode = first.code.localeCompare(second.code, 'ru', { numeric: true });
    switch (sortBy) {
      case 'name': return first.name.localeCompare(second.name, 'ru') || byCode;
      case 'name-desc': return second.name.localeCompare(first.name, 'ru') || byCode;
      case 'quantity': return first.quantity - second.quantity || byCode;
      case 'quantity-desc': return second.quantity - first.quantity || byCode;
      case 'value-desc': return second.value - first.value || byCode;
      default: return byCode;
    }
  };

  const totalInventoryValue = items.reduce((total, item) => total + item.value, 0);
  const totalItems = items.reduce((total, item) => total + item.quantity, 0);
  const uniqueCategories = [...new Set(items.map(item => item.category))].length;

  // Delete function with blocker for demo mode
  const handleDeleteInventoryItemLogic = async () => {
    if (itemToDelete) {
      if (isDemo) {
        toast.info("В демо-режиме изменения не сохраняются");
        setIsDeleteDialogOpen(false);
        setItemToDelete(null);
        return;
      }
      if (!(await setItems(rows => rows.filter(item => item.id !== itemToDelete.id)))) return;
      toast.success('Товар удалён');
    }
    setIsDeleteDialogOpen(false);
    setItemToDelete(null);
  };
  const handleDeleteInventoryItem = useDemoSaveBlocker()(handleDeleteInventoryItemLogic);

  const grouped = groupItemsByCategory(filteredItems.sort(compareItems));
  const visibleItems = grouped.flatMap(([, rows]) => rows);
  const reportDisabled = inventoryQuery.isFetching || inventoryQuery.isError || !visibleItems.length;
  const report = {
    title: 'Инвентарь' + (searchTerm.trim() ? ` — ${searchTerm.trim()}` : ''),
    headers: ['Код', 'Название', 'Категория', 'Цвет', 'Количество', 'Цена, ₸', 'Стоимость, ₸', 'Статус'],
    rows: visibleItems.map(item => [item.code, item.name, item.category, item.color, item.quantity, item.price, item.value, item.status]),
  };

  return (
    <PageContainer>
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Инвентарь</h1>
          <div className="h-1 w-32 bg-primary mt-2"></div>
        </div>
        <Button onClick={() => { setEditingId(null); setNewItem({code:"",name:"",category:"",quantity:0,price:0,color:""}); setIsAddDialogOpen(true); }} className="flex items-center gap-2">
          <PlusCircle className="h-4 w-4" />
          <span>Добавить товар</span>
        </Button>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
        <DashboardCard title="Общая стоимость">
          <div className="text-3xl font-semibold mb-2">{totalInventoryValue.toLocaleString()} ₸</div>
          <div className="text-sm text-gray-600">Общая стоимость всех товаров</div>
        </DashboardCard>
        
        <DashboardCard title="Всего товаров">
          <div className="text-3xl font-semibold mb-2">{totalItems}</div>
          <div className="text-sm text-gray-600">Количество единиц товаров</div>
        </DashboardCard>
        
        <DashboardCard title="Категории">
          <div className="text-3xl font-semibold mb-2">{uniqueCategories}</div>
          <div className="text-sm text-gray-600">Количество категорий товаров</div>
        </DashboardCard>
      </div>
      
      <DashboardCard title="Управление инвентарем">
        <div className="flex flex-col md:flex-row gap-4 mb-4 items-start md:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
            <Input 
              placeholder="Поиск по названию, коду или категории" 
              className="pl-10" 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={reportDisabled}>
                  <FileText className="h-4 w-4" />
                  Отчет
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={reportDisabled} onSelect={() => { if (!reportDisabled) downloadCsv(report); }}>CSV для Excel</DropdownMenuItem>
                <DropdownMenuItem disabled={reportDisabled} onSelect={() => { if (!reportDisabled) printTable(report); }}>Печать / PDF</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <ArrowUpDown className="h-4 w-4" />
                  Сортировать
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup value={sortBy} onValueChange={value => setSortBy(value as InventorySort)}>
                  {sortOptions.map(option => <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <p className="text-sm text-muted-foreground mb-4">Внутри каждой категории: {sortOptions.find(option => option.value === sortBy)?.label}. В отчет входят показанные товары.</p>
        {inventoryQuery.isFetching && <p role="status" className="mb-4">Загрузка инвентаря…</p>}
        {inventoryQuery.isError && <p role="alert" className="mb-4">Не удалось загрузить инвентарь. <button className="underline" onClick={() => void inventoryQuery.refetch()}>Повторить</button></p>}
        
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b text-left">
                <th className="pb-2 font-medium">Код</th>
                <th className="pb-2 font-medium">Название</th>
                <th className="pb-2 font-medium">Категория</th>
                <th className="pb-2 font-medium">Цвет</th>
                <th className="pb-2 font-medium">Кол-во</th>
                <th className="pb-2 font-medium">Цена (₸)</th>
                <th className="pb-2 font-medium">Стоимость (₸)</th>
                <th className="pb-2 font-medium">Статус</th>
                <th className="pb-2 font-medium text-right">Действия</th>
              </tr>
            </thead>
            <tbody>
              {grouped.map(([category, itemList]) => (
                <React.Fragment key={category}>
                  <tr className="bg-gray-100 border-b">
                    <td colSpan={9} className="py-2 font-semibold">{category}</td>
                  </tr>
                  {itemList.map(item => (
                    <tr key={item.id} className="border-b">
                      <td className="py-3">{item.code}</td>
                      <td className="py-3">{item.name}</td>
                      <td className="py-3">{item.category}</td>
                      <td className="py-3">{item.color}</td>
                      <td className="py-3">{item.quantity}</td>
                      <td className="py-3">{item.price.toLocaleString()}</td>
                      <td className="py-3">{item.value.toLocaleString()}</td>
                      <td className="py-3">
                        <span className={`px-2 py-1 rounded text-xs font-medium ${
                          item.status === 'В наличии' ? 'bg-green-100 text-green-800' : 
                          item.status === 'Мало' ? 'bg-yellow-100 text-yellow-800' : 
                          'bg-red-100 text-red-800'
                        }`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={()=>{setEditingId(item.id);setNewItem({...item});setIsAddDialogOpen(true);}}>
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 text-red-500"
                            onClick={() => {
                              setItemToDelete(item);
                              setIsDeleteDialogOpen(true);
                            }}
                            aria-label="Удалить"
                          >
                            <Trash className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
              {!inventoryQuery.isFetching && !inventoryQuery.isError && visibleItems.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-gray-500">
                    Товары не найдены
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </DashboardCard>

      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>{editingId ? "Редактировать товар" : "Добавить товар"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="itemCode">Код товара *</Label>
                <Input 
                  id="itemCode" 
                  placeholder="PR-000" 
                  value={newItem.code}
                  onChange={(e) => setNewItem({...newItem, code: e.target.value})}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="itemName">Название *</Label>
                <Input 
                  id="itemName" 
                  placeholder="Название товара" 
                  value={newItem.name}
                  onChange={(e) => setNewItem({...newItem, name: e.target.value})}
                />
              </div>
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="itemCategory">Категория *</Label>
                <Input 
                  id="itemCategory" 
                  placeholder="Категория (например, Ламинат)"
                  className="min-w-[170px] max-w-xs"
                  value={newItem.category}
                  onChange={(e) => setNewItem({...newItem, category: e.target.value})}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="itemColor">Цвет</Label>
                <Input 
                  id="itemColor" 
                  placeholder="Цвет" 
                  value={newItem.color}
                  onChange={(e) => setNewItem({...newItem, color: e.target.value})}
                />
              </div>
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="itemQuantity">Количество *</Label>
                <Input 
                  id="itemQuantity" 
                  type="number" 
                  min="0" 
                  placeholder="0" 
                  value={newItem.quantity}
                  onChange={(e) => setNewItem({...newItem, quantity: parseInt(e.target.value) || 0})}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="itemPrice">Цена за единицу (₸) *</Label>
                <Input 
                  id="itemPrice" 
                  type="number" 
                  min="0" 
                  placeholder="0" 
                  value={newItem.price}
                  onChange={(e) => setNewItem({...newItem, price: parseInt(e.target.value) || 0})}
                />
              </div>
            </div>
            
            <div className="pt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
                Отмена
              </Button>
              <Button onClick={handleAddItem}>
                Добавить товар
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={(open) => {
        setIsDeleteDialogOpen(open);
        if (!open) setItemToDelete(null);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Удалить товар</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            Вы уверены, что хотите удалить товар{' '}
            <span className="font-bold">{itemToDelete?.name}</span> ({itemToDelete?.code})?
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIsDeleteDialogOpen(false)}>Отмена</Button>
            <Button variant="destructive" onClick={handleDeleteInventoryItem}>Удалить</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
};

export default Inventory;
