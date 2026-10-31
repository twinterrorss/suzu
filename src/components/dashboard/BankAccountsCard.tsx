
import React from "react";
import DashboardCard from "@/components/dashboard/DashboardCard";

interface BankAccountsCardProps {
  checkingAmount: number;
  cashAmount: number;
}

const BankAccountsCard: React.FC<BankAccountsCardProps> = ({ checkingAmount, cashAmount }) => (
  <DashboardCard title="Банковские счета">
    <div className="space-y-4">
      <div>
        <div className="text-sm text-gray-600 mb-1">Расчетный счет</div>
        <div className="text-2xl font-semibold">₸ {checkingAmount.toLocaleString()}</div>
      </div>
      <div className="pt-4 border-t">
        <div className="text-sm text-gray-600 mb-1">Cash (Наличные)</div>
        <div className="text-2xl font-semibold">₸ {cashAmount.toLocaleString()}</div>
      </div>
    </div>
  </DashboardCard>
);

export default BankAccountsCard;
