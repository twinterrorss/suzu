import {parseBusinessDate,withinDates} from '@/utils/dates';
import {useCollection} from '@/hooks/useCollection';
import React, { useState, useMemo } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PlusCircle, FileText, Search, Download } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import CreateDocumentDialog from '@/components/power-of-attorney/CreateDocumentDialog';
import PowerOfAttorneyFilters from '@/components/power-of-attorney/PowerOfAttorneyFilters';
import { generatePowerOfAttorneyPDF } from '@/utils/pdfGenerator';
import { useAuth } from '@/contexts/auth';

interface FilterState {
  status: string;
  recipientType: string;
  dateFrom: Date | undefined;
  dateTo: Date | undefined;
  searchQuery: string;
}

const PowerOfAttorney = () => {
  const { profile } = useAuth();
  const [filters, setFilters] = useState<FilterState>({
    status: 'all',
    recipientType: 'all',
    dateFrom: undefined,
    dateTo: undefined,
    searchQuery: ''
  });

  const mockDocuments = [
    {
      id: "1",
      number: "ДОВ-001/2024",
      recipient: "Иванов Иван Иванович",
      goods: "Строительные материалы",
      date: "15.12.2024", // Дата выдачи
      expiryDate: "15.01.2025", // Дата окончания
      recipientType: "individual"
    },
    {
      id: "2",
      number: "ДОВ-002/2024", 
      recipient: "ТОО 'КазСтрой'",
      goods: "Металлопрокат",
      date: "14.12.2024",
      expiryDate: "14.01.2025",
      recipientType: "organization"
    },
    {
      id: "3",
      number: "ДОВ-003/2024", 
      recipient: "Петров Петр Петрович",
      goods: "Офисные принадлежности",
      date: "10.11.2024",
      expiryDate: "10.12.2024",
      recipientType: "individual"
    },
    {
      id: "4",
      number: "ДОВ-004/2024", 
      recipient: "ТОО 'Альфа'",
      goods: "Компьютерная техника",
      date: "05.11.2024",
      expiryDate: "05.12.2024",
      recipientType: "organization"
    },
  ];

  const getDocumentStatus = (expiryDate: string) => {
    const today = new Date();
    const expiry = parseBusinessDate(expiryDate);
    expiry.setHours(23,59,59,999);
    return expiry >= today ? 'Активна' : 'Просрочена';
  };

  const [documents]=useCollection("powers_of_attorney",mockDocuments);
  const documentsWithStatus = useMemo(() => {
    return documents.map(doc => ({
      ...doc,
      status: getDocumentStatus(doc.expiryDate)
    }));
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    return documentsWithStatus.filter(doc => {
      // Status filter
      if (filters.status !== 'all' && doc.status !== filters.status) {
        return false;
      }

      // Recipient type filter
      if (filters.recipientType !== 'all' && doc.recipientType !== filters.recipientType) {
        return false;
      }

      // Date range filter
      if (!withinDates(doc.date,filters.dateFrom,filters.dateTo)) return false;

      // Search query filter
      if (filters.searchQuery) {
        const searchTerm = filters.searchQuery.toLowerCase();
        return (
          doc.number.toLowerCase().includes(searchTerm) ||
          doc.recipient.toLowerCase().includes(searchTerm) ||
          doc.goods.toLowerCase().includes(searchTerm)
        );
      }

      return true;
    });
  }, [documentsWithStatus, filters]);

  const activeCount = filteredDocuments.filter(doc => doc.status === 'Активна').length;
  const expiredCount = filteredDocuments.filter(doc => doc.status === 'Просрочена').length;
  const totalCount = filteredDocuments.length;

  const handleDownload = (document: typeof documentsWithStatus[0]) => {
    generatePowerOfAttorneyPDF(document, profile);
  };

  const handleClearFilters = () => {
    setFilters({
      status: 'all',
      recipientType: 'all',
      dateFrom: undefined,
      dateTo: undefined,
      searchQuery: ''
    });
  };

  return (
    <PageContainer>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight">Доверенность на получение товара</h1>
            <p className="text-muted-foreground mt-2">
              Управление доверенностями на получение товарно-материальных ценностей
            </p>
          </div>
          <CreateDocumentDialog>
            <Button className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
              <PlusCircle className="h-4 w-4" />
              Создать доверенность
            </Button>
          </CreateDocumentDialog>
        </div>

        <div className="flex items-center gap-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Поиск доверенностей..." 
              className="pl-8" 
              value={filters.searchQuery}
              onChange={(e) => setFilters(prev => ({ ...prev, searchQuery: e.target.value }))}
            />
          </div>
          <PowerOfAttorneyFilters 
            filters={filters}
            onFiltersChange={setFilters}
            onClearFilters={handleClearFilters}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Всего доверенностей</CardTitle>
              <FileText className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{totalCount}</div>
              <p className="text-xs text-muted-foreground">
                За текущий месяц
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Активные</CardTitle>
              <FileText className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{activeCount}</div>
              <p className="text-xs text-muted-foreground">
                Действующие документы
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Просроченные</CardTitle>
              <FileText className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{expiredCount}</div>
              <p className="text-xs text-muted-foreground">
                Требуют обновления
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Список доверенностей</CardTitle>
            <CardDescription>
              {totalCount === documentsWithStatus.length 
                ? "Все выданные доверенности на получение товаров"
                : `Показано ${totalCount} из ${documentsWithStatus.length} доверенностей`
              }
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {filteredDocuments.length === 0 ? (
                <div className="text-center py-8">
                  <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                  <h3 className="text-lg font-semibold mb-2">Доверенности не найдены</h3>
                  <p className="text-muted-foreground">
                    Попробуйте изменить критерии поиска или очистить фильтры
                  </p>
                </div>
              ) : (
                filteredDocuments.map((doc) => (
                  <div key={doc.id} className="flex items-center justify-between p-4 border rounded-lg">
                    <div className="flex items-center gap-4">
                      <FileText className="h-8 w-8 text-muted-foreground" />
                      <div>
                        <h4 className="font-semibold">{doc.number}</h4>
                        <p className="text-sm text-muted-foreground">
                          Получатель: {doc.recipient}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Товар: {doc.goods}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Дата выдачи: {doc.date}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Дата окончания: {doc.expiryDate}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <Badge variant={doc.status === 'Активна' ? 'default' : 'destructive'}>
                          {doc.status}
                        </Badge>
                        <p className="text-sm text-muted-foreground mt-1">
                          {doc.date}
                        </p>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => handleDownload(doc)}>
                        <Download className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
};

export default PowerOfAttorney;
