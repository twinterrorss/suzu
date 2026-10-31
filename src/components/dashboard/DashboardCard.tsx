
import React from 'react';
import { cn } from '@/lib/utils';

interface DashboardCardProps {
  title: string;
  subtitle?: string;
  description?: string;
  className?: string;
  children: React.ReactNode;
}

const DashboardCard: React.FC<DashboardCardProps> = ({ 
  title, 
  subtitle, 
  description,
  className, 
  children 
}) => {
  return (
    <div className={cn("bg-white p-6 rounded-lg shadow-xs", className)}>
      <div className={cn("flex items-center justify-between mb-4", !subtitle && "")}>
        <h2 className="text-lg font-medium">{title}</h2>
        {subtitle && <div className="text-sm text-gray-600">{subtitle}</div>}
      </div>
      {description && <div className="text-sm text-gray-600 mb-4">{description}</div>}
      {children}
    </div>
  );
};

export default DashboardCard;
