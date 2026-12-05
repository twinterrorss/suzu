
import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

// Matches fields from AddEmployeeForm and demo seed
interface Employee {
  id: string;
  name: string;
  position: string;
  employmentType: string;
  salary: number;
  hireDate: string;
  avatarText: string;
  basicDeduction?: boolean;

  // Additional fields for parity with AddEmployeeForm
  email?: string;
  phone?: string;
  iin?: string;
  socialFundNumber?: string;

  // Local ID fields
  localIdNumber?: string;
  localIdIssuedAt?: string;
  localIdIssuedBy?: string;
  localIdExpiresAt?: string;
}

interface EmployeeDetailsModalProps {
  employee: Employee | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (employee: Employee) => Promise<boolean>;
}

const EmployeeDetailsModal: React.FC<EmployeeDetailsModalProps> = ({ 
  employee, 
  isOpen, 
  onClose, 
  onSave 
}) => {
  const [editedEmployee, setEditedEmployee] = useState<Employee | null>(null);

  useEffect(() => {
    if (employee) {
      setEditedEmployee({...employee});
    }
  }, [employee]);

  if (!editedEmployee) return null;

  const handleField = <K extends keyof Employee>(key: K, val: Employee[K]) => {
    setEditedEmployee(e => e ? { ...e, [key]: val } : e);
  };

  const handleSave = async () => {
    if (!Number.isFinite(editedEmployee.salary) || editedEmployee.salary < 0 || !editedEmployee.name.trim()) return;
    if (await onSave(editedEmployee!)) onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Редактировать сотрудника</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="name">ФИО</Label>
              <Input 
                id="name" 
                value={editedEmployee.name}
                onChange={(e) => handleField("name", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="position">Должность</Label>
              <Input 
                id="position" 
                value={editedEmployee.position}
                onChange={(e) => handleField("position", e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="email">Электронная почта</Label>
              <Input
                id="email"
                type="email"
                value={editedEmployee.email || ""}
                onChange={(e) => handleField("email", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Телефон</Label>
              <Input
                id="phone"
                value={editedEmployee.phone || ""}
                onChange={(e) => handleField("phone", e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="employmentType">Тип занятости</Label>
              <Select 
                value={editedEmployee.employmentType === 'Полная ставка' ? 'full-time' : editedEmployee.employmentType === 'Частичная занятость' ? 'part-time' : 'contract'}
                onValueChange={(value) =>
                  handleField(
                    "employmentType",
                    value === 'full-time'
                      ? 'Полная ставка'
                      : value === 'part-time'
                        ? 'Частичная занятость'
                        : 'Контракт'
                  )
                }
              >
                <SelectTrigger id="employmentType">
                  <SelectValue placeholder="Выберите тип занятости" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="full-time">Полная ставка</SelectItem>
                  <SelectItem value="part-time">Частичная занятость</SelectItem>
                  <SelectItem value="contract">Контракт</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="salary">Зарплата (тенге)</Label>
              <Input 
                id="salary" 
                type="number"
                value={editedEmployee.salary}
                onChange={(e) => handleField("salary", parseInt(e.target.value) || 0)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="iin">ИИН</Label>
              <Input
                id="iin"
                value={editedEmployee.iin || ""}
                onChange={(e) => handleField("iin", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="socialFundNumber">Номер соц. фонда</Label>
              <Input
                id="socialFundNumber"
                value={editedEmployee.socialFundNumber || ""}
                onChange={(e) => handleField("socialFundNumber", e.target.value)}
              />
            </div>
          </div>

          {/* Local ID section */}
          <fieldset className="border border-muted rounded-md p-4 mb-2">
            <legend className="text-base font-medium px-2">Удостоверение личности</legend>
            <div className="grid md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="localIdNumber">Номер удостоверения</Label>
                <Input
                  id="localIdNumber"
                  maxLength={12}
                  value={editedEmployee.localIdNumber || ""}
                  onChange={e => handleField("localIdNumber", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="localIdIssuedAt">Когда выдано</Label>
                <Input
                  id="localIdIssuedAt"
                  type="date"
                  value={editedEmployee.localIdIssuedAt || ""}
                  onChange={e => handleField("localIdIssuedAt", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="localIdIssuedBy">Кем выдано</Label>
                <Input
                  id="localIdIssuedBy"
                  value={editedEmployee.localIdIssuedBy || ""}
                  onChange={e => handleField("localIdIssuedBy", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="localIdExpiresAt">Срок действия до</Label>
                <Input
                  id="localIdExpiresAt"
                  type="date"
                  value={editedEmployee.localIdExpiresAt || ""}
                  onChange={e => handleField("localIdExpiresAt", e.target.value)}
                />
              </div>
            </div>
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="hireDate">Дата приема на работу</Label>
            <Input 
              id="hireDate" 
              type="date"
              value={editedEmployee.hireDate}
              onChange={(e) => handleField("hireDate", e.target.value)}
            />
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={editedEmployee.basicDeduction ?? true}
              onChange={e => handleField("basicDeduction", e.target.checked)}
            />
            <span>Есть заявление на базовый вычет ИПН (30 МРП)<span className="block text-muted-foreground">Ставится в новые ведомости; без заявления вычет не применяется</span></span>
          </label>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="outline" onClick={onClose}>Отмена</Button>
            <Button onClick={handleSave}>Сохранить изменения</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default EmployeeDetailsModal;
