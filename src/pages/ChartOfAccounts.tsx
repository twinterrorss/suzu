
import React from 'react';
import PageContainer from '@/components/layout/PageContainer';
import ChartOfAccountsTable from '@/components/accounting/ChartOfAccountsTable';

const ChartOfAccounts = () => {
  return (
    <PageContainer>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">План счетов</h1>
          <p className="text-muted-foreground mt-1">
            Управление планом счетов бухгалтерского учета
          </p>
        </div>
        
        <ChartOfAccountsTable />
      </div>
    </PageContainer>
  );
};

export default ChartOfAccounts;
