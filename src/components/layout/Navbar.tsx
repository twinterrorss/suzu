import {useState} from 'react';
import {useNavigate} from 'react-router-dom';
import SupportLink from './SupportLink';
import {Input} from '@/components/ui/input';
import {Button} from '@/components/ui/button';
import HelpLink from './HelpLink';
import UserProfileMenu from './UserProfileMenu';
import {toast} from 'sonner';
import {sectionOf, track, yesNo} from '@/lib/analytics';
const sections=[['Обзор бизнеса','/dashboard'],['Продажи','/sales'],['Расходы','/expenses'],['Операции','/transactions'],['Счета','/invoices'],['Клиенты','/clients'],['Договоры','/contracts'],['ЭСФ','/esf'],['Отчёты','/reports'],['Сотрудники','/employees'],['Зарплата','/payroll'],['Налоги','/kazakhstan-tax'],['Декларации','/declarations'],['План счетов','/chart-of-accounts'],['Категории','/categories'],['Инвентарь','/inventory'],['Доверенности','/power-of-attorney'],['Перенос из 1С','/import'],['Поддержка','/support'],['Настройки','/settings'],['Помощь','/help']];
export default function Navbar(){
 const [search,setSearch]=useState('');const navigate=useNavigate();
 return <div className="bg-background border-b sticky top-0 z-30"><div className="flex h-16 items-center gap-3 pl-16 pr-4 md:px-6"><form className="flex gap-2 flex-1 max-w-md" onSubmit={event=>{event.preventDefault();const value=search.trim().toLocaleLowerCase('ru');if(!value)return;const match=sections.find(([name])=>name.toLocaleLowerCase('ru').includes(value));track('search_used',{section:sectionOf(location.pathname),found:yesNo(match)});if(match){navigate(match[1]);setSearch('');}else toast.info('Раздел не найден');}}><Input aria-label="Найти раздел" list="navigation-sections" placeholder="Найти раздел…" value={search} onChange={event=>setSearch(event.target.value)}/><datalist id="navigation-sections">{sections.map(([name])=><option key={name} value={name}/>)}</datalist><Button type="submit" variant="outline">Найти</Button></form><div className="ml-auto flex items-center gap-1"><HelpLink/><SupportLink/><UserProfileMenu/></div></div></div>;
}
