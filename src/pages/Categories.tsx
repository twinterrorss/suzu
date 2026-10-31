import {useState} from 'react';
import PageContainer from '@/components/layout/PageContainer';
import {useCategories,type ExpenseCategory} from '@/components/expenses/useCategories';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
export default function Categories(){
 const {categories,loading,error,createCategory,updateCategory,deleteCategory}=useCategories();
 const [draft,setDraft]=useState<Partial<ExpenseCategory>>({name:'',description:''});const [search,setSearch]=useState('');const [busy,setBusy]=useState(false);
 const save=async()=>{if(busy||!draft.name?.trim())return;setBusy(true);const saved=draft.id?await updateCategory(draft as ExpenseCategory):await createCategory({name:draft.name,description:draft.description});if(saved)setDraft({name:'',description:''});setBusy(false);};
 return <PageContainer><h1 className="text-2xl font-semibold mb-6">Категории расходов</h1><div className="bg-white border rounded-xl p-6 space-y-4"><Label htmlFor="category-name">Название</Label><Input id="category-name" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/><Label htmlFor="description">Описание</Label><Input id="description" value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/><Button disabled={busy} onClick={save}>{draft.id?'Сохранить':'Добавить'}</Button>{draft.id&&<Button variant="outline" onClick={()=>setDraft({name:'',description:''})}>Отмена</Button>}<Input aria-label="Поиск категорий" placeholder="Поиск" value={search} onChange={e=>setSearch(e.target.value)}/>{loading&&<p>Загрузка…</p>}{error&&<p role="alert">Не удалось загрузить категории: {error.message}</p>}<table className="w-full"><thead><tr><th className="text-left">Название</th><th className="text-left">Описание</th><th>Действия</th></tr></thead><tbody>{categories.filter(c=>c.name.toLowerCase().includes(search.toLowerCase())).map(c=><tr key={c.id} className="border-t"><td>{c.name}</td><td>{c.description}</td><td className="text-right"><Button variant="ghost" onClick={()=>setDraft(c)}>Редактировать</Button><Button variant="ghost" onClick={async()=>{if(confirm('Удалить категорию?'))await deleteCategory(c.id);}}>Удалить</Button></td></tr>)}</tbody></table></div></PageContainer>;
}
