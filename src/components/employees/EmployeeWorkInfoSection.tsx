
import React from "react";
import type { Control } from "react-hook-form";
import type { EmployeeFormValues } from "./AddEmployeeForm";
import { FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";

interface EmployeeWorkInfoSectionProps {
  control: Control<EmployeeFormValues>;
}

const EmployeeWorkInfoSection: React.FC<EmployeeWorkInfoSectionProps> = ({ control }) => (
  <>
    <div className="grid grid-cols-2 gap-4">
      <FormField
        control={control}
        name="employmentType"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Тип занятости</FormLabel>
            <Select onValueChange={field.onChange} defaultValue={field.value}>
              <FormControl>
                <SelectTrigger>
                  <SelectValue placeholder="Выберите тип занятости" />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                <SelectItem value="full-time">Полная ставка</SelectItem>
                <SelectItem value="part-time">Частичная занятость</SelectItem>
                <SelectItem value="contract">Контракт</SelectItem>
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="salaryAmount"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Зарплата (тенге)</FormLabel>
            <FormControl>
              <Input type="number" placeholder="150000" {...field} value={field.value ?? ''} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>

    <div className="grid grid-cols-2 gap-4">
      <FormField
        control={control}
        name="iin"
        render={({ field }) => (
          <FormItem>
            <FormLabel>ИИН</FormLabel>
            <FormControl>
              <Input placeholder="12-значный ИИН" maxLength={12} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="socialFundNumber"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Номер соц. фонда</FormLabel>
            <FormControl>
              <Input placeholder="Номер социального фонда" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  </>
);

export default EmployeeWorkInfoSection;
