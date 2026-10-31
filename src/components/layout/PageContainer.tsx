import React from 'react';
import {useDemoMode} from '@/contexts/demo';
import Navbar from './Navbar';
import Sidebar from './Sidebar';
import { cn } from '@/lib/utils';

interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
}

const PageContainer: React.FC<PageContainerProps> = ({ 
  children, 
  className
}) => {
  const {isDemo,clearDemoMode}=useDemoMode();
  const [collapsed,setCollapsed]=React.useState(false);
  return (
    <div className="min-h-screen bg-gray-50">
      <Sidebar isCollapsed={collapsed} onToggleCollapsed={()=>setCollapsed(value=>!value)} />
      <div className={cn("transition-all duration-300",collapsed?"md:ml-16":"md:ml-64")}>
        <Navbar />
        {isDemo && <div className="bg-amber-50 p-3 text-amber-900">Деморежим. Изменения не сохраняются. <button className="underline ml-2" onClick={clearDemoMode}>Выйти из деморежима</button></div>}
        <main className={cn("p-4 sm:p-6 lg:p-8", className)}>
          <div className="max-w-full">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};

export default PageContainer;
