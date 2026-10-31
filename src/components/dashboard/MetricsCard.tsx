
import React from 'react';
import { Card } from "@/components/ui/card";
import { cn } from '@/lib/utils';
import { LucideIcon } from 'lucide-react';

interface MetricsCardProps {
  title: string;
  value: string;
  icon: LucideIcon;
  description?: string;
  trend?: {
    value: string;
    isPositive: boolean;
  };
  className?: string;
}

const MetricsCard: React.FC<MetricsCardProps> = ({ 
  title, 
  value, 
  icon: Icon,
  description, 
  trend,
  className 
}) => {
  return (
    <Card className={cn(
      "relative overflow-hidden transition-all animate-slide-in-up border", 
      className
    )}>
      <div className="p-6">
        <div className="flex items-center justify-between mb-3">
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center">
            <Icon className="h-4 w-4 text-primary" />
          </div>
        </div>
        
        <div className="space-y-1">
          <h3 className="text-2xl font-bold tracking-tight">{value}</h3>
          
          {(description || trend) && (
            <div className="flex items-center text-xs">
              {trend && (
                <span className={cn(
                  "inline-flex items-center rounded-full px-1.5 py-0.5 font-medium mr-1.5",
                  trend.isPositive 
                    ? "text-green-700 bg-green-100 dark:text-green-400 dark:bg-green-900/30" 
                    : "text-red-700 bg-red-100 dark:text-red-400 dark:bg-red-900/30"
                )}>
                  {trend.isPositive ? '+' : ''}{trend.value}
                </span>
              )}
              
              {description && (
                <span className="text-muted-foreground">{description}</span>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};

export default MetricsCard;
