
import React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage
} from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import EmployeeLocalIdSection from "./EmployeeLocalIdSection";
import EmployeePersonalInfoSection from "./EmployeePersonalInfoSection";
import EmployeeWorkInfoSection from "./EmployeeWorkInfoSection";

// Only "fullName" and "hireDate" are required, all other fields optional
const employeeSchema = z.object({
  fullName: z.string().min(1, { message: "ФИО обязательно" }),
  hireDate: z.string().min(1, { message: "Дата приема на работу обязательна" }),

  // All others optional
  position: z.string().optional(),
  email: z.union([z.string().email({ message: "Неверный формат электронной почты" }), z.literal("")]).optional(),
  phone: z.string().optional(),
  employmentType: z.string().optional(),
  salaryAmount: z.coerce.number().min(0).optional(),
  iin: z.string().optional(),
  socialFundNumber: z.string().optional(),

  // Local ID fields (optional)
  localIdNumber: z.string().optional(),
  localIdIssuedAt: z.string().optional(),
  localIdIssuedBy: z.string().optional(),
  localIdExpiresAt: z.string().optional(),
});

export type EmployeeFormValues = z.infer<typeof employeeSchema>;

interface AddEmployeeFormProps {
  onClose: () => void;
  onSubmit: (data: EmployeeFormValues) => Promise<boolean>;
}

const AddEmployeeForm: React.FC<AddEmployeeFormProps> = ({ onClose, onSubmit }) => {
  const form = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeSchema),
    defaultValues: {
      fullName: '',
      position: '',
      email: '',
      phone: '',
      employmentType: '',
      salaryAmount: undefined,
      iin: '',
      socialFundNumber: '',
      hireDate: new Date().toISOString().split('T')[0],
      localIdNumber: "",
      localIdIssuedAt: "",
      localIdIssuedBy: "",
      localIdExpiresAt: "",
    }
  });

  const handleSubmit = async (data: EmployeeFormValues) => {
    if (!data.fullName || !data.hireDate) {
      // validation via zod will show messages, but add extra safety
      return;
    }
    if (await onSubmit(data)) onClose();
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
        <EmployeePersonalInfoSection control={form.control} />
        <EmployeeWorkInfoSection control={form.control} />
        <EmployeeLocalIdSection control={form.control} />

        <FormField
          control={form.control}
          name="hireDate"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Дата приема на работу</FormLabel>
              <FormControl>
                <Input type="date" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex justify-end gap-2 pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit">
            Добавить сотрудника
          </Button>
        </div>
      </form>
    </Form>
  );
};

export default AddEmployeeForm;
