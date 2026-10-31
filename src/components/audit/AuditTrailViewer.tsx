
import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Search, Shield, Filter } from 'lucide-react';
import { useAuditTrail } from '@/hooks/useAuditTrail';

const AuditTrailViewer = () => {
  const { auditRecords, loading, fetchAuditTrail } = useAuditTrail();
  const [searchTerm, setSearchTerm] = useState('');
  const [tableFilter, setTableFilter] = useState('');

  const handleFilterChange = (table: string) => {
    setTableFilter(table);
    fetchAuditTrail(table || undefined);
  };

  const filteredRecords = auditRecords.filter(record =>
    record.table_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    record.action.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const getActionColor = (action: string) => {
    const colors = {
      INSERT: 'bg-green-100 text-green-800',
      UPDATE: 'bg-blue-100 text-blue-800',
      DELETE: 'bg-red-100 text-red-800',
    };
    return colors[action as keyof typeof colors] || 'bg-gray-100 text-gray-800';
  };

  const getActionLabel = (action: string) => {
    const labels = {
      INSERT: 'Создание',
      UPDATE: 'Изменение',
      DELETE: 'Удаление',
    };
    return labels[action as keyof typeof labels] || action;
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString('ru-RU');
  };

  if (loading) {
    return <div className="flex justify-center p-8">Загрузка аудита...</div>;
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-5 w-5" />
              Аудит системы
            </CardTitle>
            <CardDescription>
              История всех изменений в системе
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
              <Input
                placeholder="Поиск по таблице или действию..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={tableFilter} onValueChange={handleFilterChange}>
              <SelectTrigger className="w-full sm:w-48">
                <Filter className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Все таблицы" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Все таблицы</SelectItem>
                <SelectItem value="invoices">Счета</SelectItem>
                <SelectItem value="clients">Клиенты</SelectItem>
                <SelectItem value="chart_of_accounts">План счетов</SelectItem>
                <SelectItem value="tax_calculations">Налоговые расчеты</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Audit Trail Table */}
          <div className="overflow-x-auto">
            {filteredRecords.length === 0 ? (
              <div className="text-center py-8 text-gray-500">
                <Shield className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>Пока нет записей аудита</p>
                <p className="text-sm">Записи появятся при создании, изменении или удалении данных</p>
              </div>
            ) : (
              <table className="w-full min-w-[800px]">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 font-medium">Дата и время</th>
                    <th className="text-left py-2 font-medium">Таблица</th>
                    <th className="text-left py-2 font-medium">Действие</th>
                    <th className="text-left py-2 font-medium">ID записи</th>
                    <th className="text-left py-2 font-medium">Изменения</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((record) => (
                    <tr key={record.id} className="border-b hover:bg-gray-50">
                      <td className="py-3 text-sm">
                        {formatDate(record.created_at)}
                      </td>
                      <td className="py-3">
                        <span className="font-mono text-sm">{record.table_name}</span>
                      </td>
                      <td className="py-3">
                        <Badge className={getActionColor(record.action)}>
                          {getActionLabel(record.action)}
                        </Badge>
                      </td>
                      <td className="py-3">
                        <span className="font-mono text-sm">{record.record_id}</span>
                      </td>
                      <td className="py-3">
                        <div className="max-w-xs">
                          {record.action === 'DELETE' && record.old_values && (
                            <div className="text-xs text-red-600">
                              Удалено: {JSON.stringify(record.old_values).substring(0, 50)}...
                            </div>
                          )}
                          {record.action === 'INSERT' && record.new_values && (
                            <div className="text-xs text-green-600">
                              Создано: {JSON.stringify(record.new_values).substring(0, 50)}...
                            </div>
                          )}
                          {record.action === 'UPDATE' && (
                            <div className="text-xs text-blue-600">
                              Изменено
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default AuditTrailViewer;
