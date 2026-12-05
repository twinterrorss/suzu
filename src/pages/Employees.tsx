import { useCollection } from '@/hooks/useCollection';

import React, { useState } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import DashboardCard from '@/components/dashboard/DashboardCard';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { UserPlus, Pencil, Trash2 } from 'lucide-react';
import AddEmployeeForm, { type EmployeeFormValues } from '@/components/employees/AddEmployeeForm';
import EmployeeDetailsModal from '@/components/employees/EmployeeDetailsModal';
import { toast } from 'sonner';

export interface Employee {
  id: string;
  name: string;
  position: string;
  employmentType: string;
  salary: number;
  hireDate: string;
  avatarText: string;
  /** The employee applied for the basic IIT deduction (30 MRP); absent means yes. */
  basicDeduction?: boolean;
}

const initialEmployees: Employee[] = [
  {
    id: '1',
    name: 'Александр Иванов',
    position: 'Разработчик ПО',
    employmentType: 'Полная ставка',
    salary: 350000,
    hireDate: '2023-01-15',
    avatarText: 'АИ'
  },
  {
    id: '2',
    name: 'Анна Смирнова',
    position: 'Маркетолог',
    employmentType: 'Полная ставка',
    salary: 280000,
    hireDate: '2023-02-20',
    avatarText: 'АС'
  },
  {
    id: '3',
    name: 'Роберт Жумабаев',
    position: 'Бухгалтер',
    employmentType: 'Частичная занятость',
    salary: 200000,
    hireDate: '2023-03-10',
    avatarText: 'РЖ'
  }
];

const Employees = () => {
  const [employees, setEmployees] = useCollection<Employee>('employees', initialEmployees);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [isDetailsDialogOpen, setIsDetailsDialogOpen] = useState(false);
  const [deleteConfirmationId, setDeleteConfirmationId] = useState<string | null>(null);

  const handleAddEmployee = async (data: EmployeeFormValues) => {
    const newEmployee: Employee = {
      ...data,
      id: crypto.randomUUID(),
      name: data.fullName,
      position: data.position ?? '',
      employmentType: data.employmentType === 'full-time' ? 'Полная ставка' : data.employmentType === 'part-time' ? 'Частичная занятость' : data.employmentType === 'contract' ? 'Контракт' : '',
      salary: Number(data.salaryAmount) || 0,
      hireDate: data.hireDate,
      avatarText: data.fullName.split(' ').map((n: string) => n[0]).join('').toUpperCase().substring(0, 2)
    };
    
    if (!(await setEmployees(rows => [...rows, newEmployee]))) return false;
    toast.success('Сотрудник успешно добавлен');
    setIsAddDialogOpen(false);
    return true;
  };

  const handleEditEmployee = (employee: Employee) => {
    setSelectedEmployee(employee);
    setIsDetailsDialogOpen(true);
  };

  const handleSaveEmployee = async (updatedEmployee: Employee) => {
    const updatedEmployees = employees.map(employee => 
      employee.id === updatedEmployee.id ? updatedEmployee : employee
    );
    if (!(await setEmployees(updatedEmployees))) return false;
    toast.success('Данные сотрудника обновлены'); return true;
  };

  const handleDeleteEmployee = (id: string) => {
    setDeleteConfirmationId(id);
  };

  const confirmDeleteEmployee = async () => {
    if (!deleteConfirmationId) return;
    
    const updatedEmployees = employees.filter(employee => employee.id !== deleteConfirmationId);
    if (!(await setEmployees(updatedEmployees))) return false;
    toast.success('Сотрудник удален');
    setDeleteConfirmationId(null);
  };

  return (
    <PageContainer>
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Сотрудники</h1>
          <div className="h-1 w-32 bg-primary mt-2"></div>
        </div>
        <Button onClick={() => setIsAddDialogOpen(true)} className="flex items-center gap-2">
          <UserPlus className="h-4 w-4" />
          <span>Добавить сотрудника</span>
        </Button>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <DashboardCard title="Обзор сотрудников">
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-600">Всего сотрудников</span>
              <span className="font-medium">{employees.length}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-600">Полная ставка</span>
              <span className="font-medium">{employees.filter(e => e.employmentType === 'Полная ставка').length}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-600">Частичная занятость</span>
              <span className="font-medium">{employees.filter(e => e.employmentType === 'Частичная занятость').length}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-600">Ежемесячный фонд оплаты труда</span>
              <span className="font-medium">{employees.reduce((sum, emp) => sum + emp.salary, 0).toLocaleString()} ₸</span>
            </div>
          </div>
        </DashboardCard>
        
        <DashboardCard title="Недавно добавленные сотрудники">
          <div className="space-y-4">
            {employees.slice(-3).map(employee => (
              <div key={employee.id} className="p-3 border rounded-md flex items-center gap-3">
                <div className="w-10 h-10 bg-gray-200 rounded-full flex items-center justify-center text-gray-700">
                  {employee.avatarText}
                </div>
                <div className="flex-1">
                  <div className="font-medium">{employee.name}</div>
                  <div className="text-sm text-gray-600">{employee.position}</div>
                </div>
                <div className="text-sm font-medium text-primary">{employee.employmentType}</div>
              </div>
            ))}
          </div>
        </DashboardCard>
      </div>

      <div className="mt-6">
        <DashboardCard title="Список сотрудников">
          <div className="mt-2 overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b text-left">
                  <th className="pb-2 font-medium">Имя</th>
                  <th className="pb-2 font-medium">Должность</th>
                  <th className="pb-2 font-medium">Тип занятости</th>
                  <th className="pb-2 font-medium">Зарплата</th>
                  <th className="pb-2 font-medium">Дата приема</th>
                  <th className="pb-2 font-medium text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                {employees.map(employee => (
                  <tr key={employee.id} className="border-b">
                    <td className="py-3 flex items-center gap-2">
                      <div className="w-8 h-8 bg-gray-200 rounded-full flex items-center justify-center text-xs">
                        {employee.avatarText}
                      </div>
                      <span>{employee.name}</span>
                    </td>
                    <td className="py-3">{employee.position}</td>
                    <td className="py-3">{employee.employmentType}</td>
                    <td className="py-3">{employee.salary.toLocaleString()} ₸</td>
                    <td className="py-3">{new Date(employee.hireDate).toLocaleDateString('ru-RU')}</td>
                    <td className="py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button aria-label={'Редактировать: ' + employee.name} variant="ghost" size="icon" onClick={() => handleEditEmployee(employee)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button aria-label={'Удалить: ' + employee.name} variant="ghost" size="icon" className="text-red-500" onClick={() => handleDeleteEmployee(employee.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DashboardCard>
      </div>

      {/* Add Employee Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Добавить сотрудника</DialogTitle>
          </DialogHeader>
          <AddEmployeeForm 
            onClose={() => setIsAddDialogOpen(false)} 
            onSubmit={handleAddEmployee}
          />
        </DialogContent>
      </Dialog>

      {/* Edit Employee Modal */}
      <EmployeeDetailsModal 
        employee={selectedEmployee}
        isOpen={isDetailsDialogOpen}
        onClose={() => {
          setIsDetailsDialogOpen(false);
          setSelectedEmployee(null);
        }}
        onSave={handleSaveEmployee}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteConfirmationId !== null} onOpenChange={() => setDeleteConfirmationId(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Подтверждение удаления</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p>Вы уверены, что хотите удалить этого сотрудника? Это действие нельзя отменить.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteConfirmationId(null)}>
              Отмена
            </Button>
            <Button variant="destructive" onClick={confirmDeleteEmployee}>
              Удалить
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
};

export default Employees;
