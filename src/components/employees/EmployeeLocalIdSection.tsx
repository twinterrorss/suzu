
import React from "react";
import type { Control } from "react-hook-form";
import type { EmployeeFormValues } from "./AddEmployeeForm";
import { FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";

interface EmployeeLocalIdSectionProps {
  control: Control<EmployeeFormValues>;
}

const EmployeeLocalIdSection: React.FC<EmployeeLocalIdSectionProps> = ({ control }) => (
  <fieldset className="border border-muted rounded-md p-4 mb-2">
    <legend className="text-base font-medium px-2">
      Удостоверение личности
    </legend>
    <div className="grid md:grid-cols-2 gap-4 pt-2">
      <FormField
        control={control}
        name="localIdNumber"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Номер удостоверения</FormLabel>
            <FormControl>
              <Input placeholder="12-значный номер" maxLength={12} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="localIdIssuedAt"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Когда выдано</FormLabel>
            <FormControl>
              <Input type="date" placeholder="ГГГГ-ММ-ДД" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="localIdIssuedBy"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Кем выдано</FormLabel>
            <FormControl>
              <Input placeholder="МВД РК, отдел по..." {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="localIdExpiresAt"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Срок действия до</FormLabel>
            <FormControl>
              <Input type="date" placeholder="ГГГГ-ММ-ДД" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  </fieldset>
);

export default EmployeeLocalIdSection;
