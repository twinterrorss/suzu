
import React from 'react';
import PageContainer from '@/components/layout/PageContainer';
import DashboardCard from '@/components/dashboard/DashboardCard';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import SaleDialog from '@/components/sales/SaleDialog';
import SaleViewDialog from '@/components/sales/SaleViewDialog';
import SalesTable from '@/components/sales/SalesTable';
import SalesSummaryCards from '@/components/sales/SalesSummaryCards';
import SalesDateRangeFilter from '@/components/sales/SalesDateRangeFilter';
import { useSalesLogic } from '@/hooks/useSalesLogic';

const Sales = () => {
  const {
    sales,
    dialogOpen,
    setDialogOpen,
    viewingSale,
    viewDialogOpen,
    setViewDialogOpen,
    saleDraft,
    setSaleDraft,
    isEditing,
    dateRange,
    setDateRange,
    isCalendarOpen,
    setIsCalendarOpen,
    openAddDialog,
    handleSave,
    handleEditClick,
    handleDeleteSale,
    handleViewSale,
  } = useSalesLogic();

  return (
    <PageContainer>
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Продажи</h1>
          <div className="h-1 w-32 bg-primary mt-2"></div>
        </div>
        <Button 
          onClick={openAddDialog} 
          className="flex items-center gap-2"
        >
          <Plus className="h-4 w-4" />
          <span>Добавить продажу</span>
        </Button>
      </div>
      
      <SalesSummaryCards />
      
      <SalesDateRangeFilter
        dateRange={dateRange}
        setDateRange={setDateRange}
        isCalendarOpen={isCalendarOpen}
        setIsCalendarOpen={setIsCalendarOpen}
      />

      <DashboardCard title="Все продажи">
        <SalesTable
          sales={sales}
          onEdit={handleEditClick}
          onDelete={handleDeleteSale}
          onView={handleViewSale}
        />
      </DashboardCard>

      <SaleDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        saleDraft={saleDraft}
        setSaleDraft={setSaleDraft}
        onSave={handleSave}
        isEdit={isEditing}
      />

      <SaleViewDialog
        sale={viewingSale}
        open={viewDialogOpen}
        onOpenChange={setViewDialogOpen}
      />
    </PageContainer>
  );
};

export default Sales;
