import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Plus, Edit, Trash2, BookOpen } from 'lucide-react';
import { useChartOfAccounts, ChartOfAccount } from '@/hooks/useChartOfAccounts';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

type AccountType = 'Assets' | 'Liabilities' | 'Equity' | 'Revenue' | 'Expenses';

const ChartOfAccountsTable = () => {
  const { accounts, loading, error, createAccount, updateAccount, deleteAccount } = useChartOfAccounts();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ChartOfAccount | null>(null);
  const [formData, setFormData] = useState({
    account_code: '',
    account_name: '',
    account_type: 'Assets' as AccountType,
    is_active: true,
  });

  const handleOpenDialog = (account?: ChartOfAccount) => {
    if (account) {
      setEditingAccount(account);
      setFormData({
        account_code: account.account_code,
        account_name: account.account_name,
        account_type: account.account_type,
        is_active: account.is_active,
      });
    } else {
      setEditingAccount(null);
      setFormData({
        account_code: '',
        account_name: '',
        account_type: 'Assets',
        is_active: true,
      });
    }
    setIsDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formData.account_code.trim() || !formData.account_name.trim()) return;
    let saved = false;
    if (editingAccount) {
      saved = await updateAccount(editingAccount.id, formData);
    } else {
      saved = await createAccount(formData);
    }
    if(saved) setIsDialogOpen(false);
  };

  const handleDelete = async (id: string) => {
    if (confirm('Вы уверены, что хотите удалить этот счет?')) {
      await deleteAccount(id);
    }
  };

  const getAccountTypeColor = (type: AccountType) => {
    const colors = {
      Assets: 'bg-blue-100 text-blue-800',
      Liabilities: 'bg-red-100 text-red-800',
      Equity: 'bg-green-100 text-green-800',
      Revenue: 'bg-purple-100 text-purple-800',
      Expenses: 'bg-orange-100 text-orange-800',
    };
    return colors[type] || 'bg-gray-100 text-gray-800';
  };

  const getAccountTypeLabel = (type: AccountType) => {
    const labels = {
      Assets: 'Активы',
      Liabilities: 'Обязательства',
      Equity: 'Капитал',
      Revenue: 'Доходы',
      Expenses: 'Расходы',
    };
    return labels[type] || type;
  };

  if(error) return <p role="alert">Не удалось загрузить план счетов: {error.message}</p>;
  if (loading) {
    return <div className="flex justify-center p-8">Загрузка...</div>;
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <BookOpen className="h-5 w-5" />
                План счетов
              </CardTitle>
              <CardDescription>
                Казахстанский план счетов бухгалтерского учета
              </CardDescription>
            </div>
            <Button onClick={() => handleOpenDialog()}>
              <Plus className="h-4 w-4 mr-2" />
              Добавить счет
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-2 font-medium">Код счета</th>
                  <th className="text-left py-2 font-medium">Наименование</th>
                  <th className="text-left py-2 font-medium">Тип</th>
                  <th className="text-left py-2 font-medium">Статус</th>
                  <th className="text-right py-2 font-medium">Действия</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id} className="border-b hover:bg-gray-50">
                    <td className="py-3 font-mono">{account.account_code}</td>
                    <td className="py-3">{account.account_name}</td>
                    <td className="py-3">
                      <Badge className={getAccountTypeColor(account.account_type)}>
                        {getAccountTypeLabel(account.account_type)}
                      </Badge>
                    </td>
                    <td className="py-3">
                      <Badge variant={account.is_active ? 'default' : 'secondary'}>
                        {account.is_active ? 'Активен' : 'Неактивен'}
                      </Badge>
                    </td>
                    <td className="py-3">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenDialog(account)}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(account.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingAccount ? 'Редактировать счет' : 'Добавить счет'}
            </DialogTitle>
            <DialogDescription>
              Заполните информацию о счете
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="account_code">Код счета</Label>
              <Input
                id="account_code"
                value={formData.account_code}
                onChange={(e) => setFormData({ ...formData, account_code: e.target.value })}
                placeholder="1000"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="account_name">Наименование</Label>
              <Input
                id="account_name"
                value={formData.account_name}
                onChange={(e) => setFormData({ ...formData, account_name: e.target.value })}
                placeholder="Наименование счета"
              />
            </div>
            
            <div className="space-y-2">
              <Label>Тип счета</Label>
              <Select
                value={formData.account_type}
                onValueChange={(value: AccountType) => setFormData({ ...formData, account_type: value })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Assets">Активы</SelectItem>
                  <SelectItem value="Liabilities">Обязательства</SelectItem>
                  <SelectItem value="Equity">Капитал</SelectItem>
                  <SelectItem value="Revenue">Доходы</SelectItem>
                  <SelectItem value="Expenses">Расходы</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Отмена
            </Button>
            <Button onClick={handleSave}>
              {editingAccount ? 'Сохранить' : 'Создать'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ChartOfAccountsTable;
