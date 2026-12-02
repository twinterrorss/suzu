import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import {
  BarChart3,
  ShoppingCart,
  Receipt,
  ArrowUpDown,
  FileText,
  Users,
  PieChart,
  UserPlus,
  DollarSign,
  Calculator,
  Settings,
  Tag,
  Package,
  FileCheck,
  FileSignature,
  ReceiptText,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Menu,
  Import,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import HelpLink from './HelpLink';
import Logo from './Logo';

const menuItems = [
  { name: 'Дашборд', href: '/dashboard', icon: BarChart3 },
  { name: 'Продажи', href: '/sales', icon: ShoppingCart },
  { name: 'Расходы', href: '/expenses', icon: Receipt },
  { name: 'Операции', href: '/transactions', icon: ArrowUpDown },
  { name: 'Счета', href: '/invoices', icon: FileText },
  { name: 'Клиенты', href: '/clients', icon: Users },
  { name: 'Договоры', href: '/contracts', icon: FileSignature },
  { name: 'ЭСФ', href: '/esf', icon: ReceiptText },
  { name: 'Отчеты', href: '/reports', icon: PieChart },
  { name: 'Сотрудники', href: '/employees', icon: UserPlus },
  { name: 'Зарплата', href: '/payroll', icon: DollarSign },
  { name: 'Налоги', href: '/kazakhstan-tax', icon: Calculator },
  { name: 'Декларации', href: '/declarations', icon: FileCheck },
  { name: 'План счетов', href: '/chart-of-accounts', icon: BookOpen },
  { name: 'Категории', href: '/categories', icon: Tag },
  { name: 'Инвентарь', href: '/inventory', icon: Package },
  { name: 'Доверенности', href: '/power-of-attorney', icon: FileCheck },
  { name: 'Перенос из 1С', href: '/import', icon: Import },
  { name: 'Настройки', href: '/settings', icon: Settings },
];

const Sidebar = ({isCollapsed,onToggleCollapsed}:{isCollapsed:boolean;onToggleCollapsed:()=>void}) => {
  const location = useLocation();

  const [isMobileOpen, setIsMobileOpen] = useState(false);



  const toggleMobile = () => {
    setIsMobileOpen(!isMobileOpen);
  };

  return (
    <>
      {/* Mobile menu button */}
      <Button
        variant="ghost"
        size="sm"
        className="md:hidden fixed top-4 left-4 z-50"
        onClick={toggleMobile}
      >
        <Menu className="h-4 w-4" /><span className="sr-only">Меню</span>
      </Button>

      {/* Mobile overlay */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 md:hidden"
          onClick={toggleMobile}
        />
      )}

      {/* Sidebar */}
      <div
        className={cn(
          "fixed left-0 top-0 h-full bg-white border-r border-gray-200 transition-all duration-300 z-40",
          "flex flex-col",
          isCollapsed ? "w-64 md:w-16" : "w-64",
          isMobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        )}
      >
        {/* Header */}
        <div className={cn("h-16 box-content shrink-0 px-4 pl-16 md:pl-4 border-b border-gray-200 flex items-center justify-between", isCollapsed && "md:flex-col md:justify-center md:gap-0.5 md:px-0")}>
          <div className="flex items-center gap-2">
            <Logo className={cn(isCollapsed && "md:hidden")} />
            <h2 className={cn("text-lg font-semibold text-gray-800",isCollapsed&&"md:hidden")}>Suzu</h2>
            <HelpLink iconOnly={isCollapsed} onClick={() => setIsMobileOpen(false)} />
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onToggleCollapsed}
            className={cn("hidden md:flex", isCollapsed && "md:h-7 md:px-1.5")} aria-label={isCollapsed?"Развернуть меню":"Свернуть меню"}
          >
            {isCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </Button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto p-2">
          <div className="space-y-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.href;

              return (
                <Link
                  key={item.href}
                  to={item.href}
                  onClick={() => setIsMobileOpen(false)}
                  className={cn(
                    "flex items-center px-3 py-2 text-sm font-medium rounded-md transition-colors",
                    "hover:bg-gray-100 hover:text-gray-900",
                    isActive
                      ? "bg-blue-50 text-blue-700 border-r-2 border-blue-700"
                      : "text-gray-600",
                    isCollapsed ? "justify-start md:justify-center" : "justify-start"
                  )}
                  title={isCollapsed ? item.name : undefined}
                >
                  <Icon className={cn("h-5 w-5 mr-3", isCollapsed && "md:mr-0")} />
                  <span className={cn(isCollapsed&&"md:hidden")}>{item.name}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </>
  );
};

export default Sidebar;
