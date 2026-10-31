
import {useCollection} from '@/hooks/useCollection';
import React, { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { PlusCircle, CalendarIcon } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale';
import { cn } from '@/lib/utils';

interface CreateDocumentDialogProps {
  children: React.ReactNode;
}

const CreateDocumentDialog = ({ children }: CreateDocumentDialogProps) => {
  const [,saveDocuments]=useCollection<{id:string;number:string;recipient:string;goods:string;date:string;expiryDate:string;recipientType:string}>('powers_of_attorney');
  const [open, setOpen] = useState(false);
  const [issueDate, setIssueDate] = useState<Date | undefined>(new Date());
  const [expiryDate, setExpiryDate] = useState<Date>();
  const [formData, setFormData] = useState({
    recipientType: '',
    recipientName: '',
    recipientBin: '',
    contactPerson: '',
    contactPhone: '',
    goods: '',
    purpose: '',
    specialInstructions: ''
  });
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.recipientName.trim() || !formData.recipientType || !formData.goods.trim() || !expiryDate || !issueDate) {
      toast({
        title: "Ошибка",
        description: "Пожалуйста, заполните обязательные поля",
        variant: "destructive",
      });
      return;
    }

    if(expiryDate<issueDate){toast({title:'Срок действия должен быть не раньше даты выдачи',variant:'destructive'});return;}
    // Generate document number
    const docNumber = 'ДОВ-'+Date.now()+'/'+issueDate.getFullYear();

    if(!(await saveDocuments(rows=>[{...formData,id:crypto.randomUUID(),number:docNumber,recipient:formData.recipientName,date:format(issueDate,'dd.MM.yyyy'),expiryDate:format(expiryDate,'dd.MM.yyyy'),recipientType:formData.recipientType==='legal'?'organization':'individual'},...rows])))return;

    toast({
      title: "Доверенность создана",
      description: `Доверенность ${docNumber} успешно создана`,
    });

    // Reset form and close dialog
    setFormData({
      recipientType: '',
      recipientName: '',
      recipientBin: '',
      contactPerson: '',
      contactPhone: '',
      goods: '',
      purpose: '',
      specialInstructions: ''
    });
    setIssueDate(new Date());
    setExpiryDate(undefined);
    setOpen(false);
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {children}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[600px] max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Создать доверенность</DialogTitle>
          <DialogDescription>
            Заполните информацию для создания доверенности на получение товара
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="recipientType">Тип получателя *</Label>
            <Select value={formData.recipientType} onValueChange={(value) => handleInputChange('recipientType', value)}>
              <SelectTrigger>
                <SelectValue placeholder="Выберите тип получателя" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="individual">Физическое лицо</SelectItem>
                <SelectItem value="legal">Юридическое лицо</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="recipientName">
                {formData.recipientType === 'individual' ? 'ФИО получателя *' : 'Наименование организации *'}
              </Label>
              <Input
                id="recipientName"
                value={formData.recipientName}
                onChange={(e) => handleInputChange('recipientName', e.target.value)}
                placeholder={formData.recipientType === 'individual' ? 'Иванов Иван Иванович' : 'ТОО "Название"'}
                required
              />
            </div>
            {formData.recipientType === 'legal' && (
              <div className="space-y-1">
                <Label htmlFor="recipientBin">БИН/ИИН</Label>
                <Input
                  id="recipientBin"
                  value={formData.recipientBin}
                  onChange={(e) => handleInputChange('recipientBin', e.target.value)}
                  placeholder="123456789012"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="contactPerson">Контактное лицо</Label>
              <Input
                id="contactPerson"
                value={formData.contactPerson}
                onChange={(e) => handleInputChange('contactPerson', e.target.value)}
                placeholder="ФИО контактного лица"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="contactPhone">Телефон</Label>
              <Input
                id="contactPhone"
                value={formData.contactPhone}
                onChange={(e) => handleInputChange('contactPhone', e.target.value)}
                placeholder="+7 (xxx) xxx-xx-xx"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="goods">Перечень товаров *</Label>
            <Textarea
              id="goods"
              value={formData.goods}
              onChange={(e) => handleInputChange('goods', e.target.value)}
              placeholder="Укажите наименование и количество товаров для получения"
              rows={3}
              required
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="purpose">Цель получения</Label>
            <Input
              id="purpose"
              value={formData.purpose}
              onChange={(e) => handleInputChange('purpose', e.target.value)}
              placeholder="Для производственных нужд"
            />
          </div>

          {/* Дата выдачи */}
          <div className="space-y-1">
            <Label>Дата выдачи *</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    'w-full justify-start text-left font-normal',
                    !issueDate && 'text-muted-foreground'
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {issueDate ? format(issueDate, 'PPP', { locale: ru }) : 'Выберите дату'}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={issueDate}
                  onSelect={setIssueDate}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
          </div>

          {/* Дата окончания */}
          <div className="space-y-1">
            <Label>Дата окончания *</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    'w-full justify-start text-left font-normal',
                    !expiryDate && 'text-muted-foreground'
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {expiryDate ? format(expiryDate, 'PPP', { locale: ru }) : 'Выберите дату'}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={expiryDate}
                  onSelect={setExpiryDate}
                  disabled={(date) => !!issueDate && date < issueDate}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
          </div>

          <div className="space-y-1">
            <Label htmlFor="specialInstructions">Особые указания</Label>
            <Textarea
              id="specialInstructions"
              value={formData.specialInstructions}
              onChange={(e) => handleInputChange('specialInstructions', e.target.value)}
              placeholder="Дополнительные условия или ограничения"
              rows={2}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Отмена
            </Button>
            <Button type="submit">
              <PlusCircle className="h-4 w-4 mr-2" />
              Создать доверенность
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateDocumentDialog;
