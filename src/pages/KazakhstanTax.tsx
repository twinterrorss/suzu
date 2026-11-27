import React from 'react';
import PageContainer from '@/components/layout/PageContainer';
import TaxCalculatorCard from '@/components/tax/TaxCalculatorCard';
import TaxFormsGenerator from '@/components/tax/TaxFormsGenerator';
import RegimeTaxCard from '@/components/tax/RegimeTaxCard';
import VatCard from '@/components/tax/VatCard';

const KazakhstanTax = () => {
  return (
    <PageContainer>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Налоги Казахстан</h1>
          <p className="text-muted-foreground mt-1">
            Налог по режиму компании, НДС, зарплатные налоги и выгрузка сохранённых расчётов
          </p>
        </div>
        
        <RegimeTaxCard />

        <VatCard />

        <h2 className="text-xl font-semibold">Зарплатные налоги</h2>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <TaxCalculatorCard />
          <TaxFormsGenerator />
        </div>
      </div>
    </PageContainer>
  );
};

export default KazakhstanTax;
