import {useCollection} from './useCollection';
import {calculateKazakhstanTaxes,type TaxCalculationInput,type TaxCalculationResult} from '@/utils/kazakhstanTaxCalculations';
import {toast} from 'sonner';
export interface TaxCalculationRecord extends TaxCalculationResult {id:string;employee_id?:string;calculation_period:string;created_at:string;updated_at:string;calculation_input?:TaxCalculationInput}
export function useTaxCalculations(){
 const [taxCalculations,save,query]=useCollection<TaxCalculationRecord>('tax_calculations');
 const saveTaxCalculation=async(calculation:TaxCalculationResult,period:string,input:TaxCalculationInput,employeeId?:string)=>{
  const record={...calculation,calculation_input:{...input,year:calculation.year},id:crypto.randomUUID(),employee_id:employeeId,calculation_period:period,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
  if(await save(rows=>[record,...rows]))toast.success('Налоговый расчёт сохранён');
 };
 return {taxCalculations,loading:query.isLoading,calculateTaxes:(input:TaxCalculationInput)=>calculateKazakhstanTaxes(input),saveTaxCalculation,fetchTaxCalculations:query.refetch};
}
