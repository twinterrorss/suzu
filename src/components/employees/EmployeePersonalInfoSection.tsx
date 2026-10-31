
import React from "react";
import type { Control } from "react-hook-form";
import type { EmployeeFormValues } from "./AddEmployeeForm";
import { FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";

interface EmployeePersonalInfoSectionProps {
  control: Control<EmployeeFormValues>;
}

const EmployeePersonalInfoSection: React.FC<EmployeePersonalInfoSectionProps> = ({ control }) => (
  <>
    <FormField
      control={control}
      name="fullName"
      render={({ field }) => (
        <FormItem>
          <FormLabel>ФИО</FormLabel>
          <FormControl>
            <Input placeholder="Иван Иванович Иванов" {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />

    <FormField
      control={control}
      name="position"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Должность</FormLabel>
          <FormControl>
            <Input placeholder="Разработчик" {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />

    <div className="grid grid-cols-2 gap-4">
      <FormField
        control={control}
        name="email"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Электронная почта</FormLabel>
            <FormControl>
              <Input placeholder="ivan@example.com" type="email" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="phone"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Телефон</FormLabel>
            <FormControl>
              <Input placeholder="+7 (XXX) XXX-XX-XX" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  </>
);

export default EmployeePersonalInfoSection;
