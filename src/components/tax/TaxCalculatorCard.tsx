import {useState} from 'react';
import {Card,CardContent,CardHeader,CardTitle} from '@/components/ui/card';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {useTaxCalculations} from '@/hooks/useTaxCalculations';
import type {TaxCalculationResult} from '@/utils/kazakhstanTaxCalculations';
import {errorMessage} from '@/lib/errors';
import {SUPPORTED_TAX_YEARS,SUPPORTED_YEARS_LABEL,defaultTaxYear,draftYearWarning,isSupportedTaxYear} from '@/lib/taxYears';
const pad=(n:number)=>String(n).padStart(2,'0');
const defaultPeriod=()=>{const year=defaultTaxYear();return year+'-'+pad(new Date().getFullYear()===year?new Date().getMonth()+1:1);};
const periodYear=(period:string)=>{const match=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);const year=match?Number(match[1]):NaN;return isSupportedTaxYear(year)?year:null;};
import {toast} from 'sonner';
import { nativeCheckboxClass } from '@/components/ui/native-controls';
export default function TaxCalculatorCard(){
 const {calculateTaxes,saveTaxCalculation}=useTaxCalculations();
 const [gross,setGross]=useState('');const [prior,setPrior]=useState('0');const [deduction,setDeduction]=useState(true);const [pensionEligible,setPensionEligible]=useState(true);const [period,setPeriod]=useState(defaultPeriod);const [result,setResult]=useState<TaxCalculationResult|null>(null);
 const year=periodYear(period);
 const input=()=>({grossSalary:Number(gross),year:year??undefined,taxableIncomeYearToDate:Number(prior),applyBasicDeduction:deduction,employerPensionEligible:pensionEligible});
 const calculate=()=>{if(year===null){toast.error('Выберите месяц: поддерживаются '+SUPPORTED_YEARS_LABEL);return;}try{setResult(calculateTaxes(input()));}catch(error){toast.error(errorMessage(error));}};
 const draft=year===null?null:draftYearWarning(year);
 return <Card><CardHeader><CardTitle>Калькулятор зарплаты</CardTitle></CardHeader><CardContent className="space-y-4"><p className="text-sm text-muted-foreground">Работник-резидент без льгот, полный месяц, юридическое лицо на общеустановленном режиме. Расчёт не охватывает ГПХ, ИП и специальные режимы.</p><Label htmlFor="tax-period">Месяц расчёта</Label><Input id="tax-period" type="month" min={SUPPORTED_TAX_YEARS[0]+'-01'} max={SUPPORTED_TAX_YEARS[SUPPORTED_TAX_YEARS.length-1]+'-12'} value={period} onChange={e=>{setPeriod(e.target.value);setResult(null);}}/>{draft&&<p role="note" className="text-sm text-amber-700 dark:text-amber-400">{draft}</p>}<Label htmlFor="gross">Начисленная зарплата, ₸</Label><Input id="gross" type="number" min="0" value={gross} onChange={e=>{setGross(e.target.value);setResult(null);}}/><Label htmlFor="prior">Облагаемый доход с начала года до этого месяца, ₸</Label><Input id="prior" type="number" min="0" value={prior} onChange={e=>{setPrior(e.target.value);setResult(null);}}/><label className="flex gap-2"><input className={nativeCheckboxClass} type="checkbox" checked={deduction} onChange={e=>{setDeduction(e.target.checked);setResult(null);}}/>Применять базовый вычет 30 МРП у этого работодателя</label><label className="flex gap-2"><input className={nativeCheckboxClass} type="checkbox" checked={pensionEligible} onChange={e=>{setPensionEligible(e.target.checked);setResult(null);}}/>Работник подлежит ОПВР (родился с 1975 года, без освобождения)</label><Button onClick={calculate} disabled={!gross}>Рассчитать</Button>{result&&<><dl className="grid grid-cols-2 gap-2">{[['ОПВ',result.pensionContribution],['ИПН',result.incomeTax],['ВОСМС',result.osmsContribution],['Удержания работника',result.totalDeductions],['К выплате',result.netSalary],['СН работодателя',result.socialTax],['СО работодателя',result.socialContributions],['ООСМС работодателя',result.employerOsms],['ОПВР работодателя',result.employerPension]].map(([label,value])=><div key={label} className="contents"><dt>{label}</dt><dd>{Number(value).toLocaleString('ru-RU')} ₸</dd></div>)}</dl><Button onClick={()=>{if(year===result.year)void saveTaxCalculation(result,period+'-01',input());else toast.error('Пересчитайте для выбранного месяца');}}>Сохранить расчёт</Button></>}</CardContent></Card>;
}
