import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import PageContainer from '@/components/layout/PageContainer';
import Declaration910Editor from '@/components/declarations/Declaration910Editor';
import DeclarationEditor from '@/components/declarations/DeclarationEditor';
import { useAuth } from '@/contexts/auth';
import { track } from '@/lib/analytics';
import { useCollection } from '@/hooks/useCollection';
import { SUPPORTED_TAX_YEARS, defaultTaxYear } from '@/lib/taxYears';
import { FORM_910, emptyData910, type Declaration910 } from '@/utils/declarations/form910';
import { emptyData300, type Declaration300 } from '@/utils/declarations/form300';
import { emptyData200, type Declaration200 } from '@/utils/declarations/form200';
import { emptyData100, type Declaration100 } from '@/utils/declarations/form100';
import {
  DECLARATION_KINDS, DECLARATION_STATUSES, FORMS, periodCount, periodLabel,
  type Company, type DeclarationKind, type FormCode,
} from '@/utils/declarations/common';
import type { EntityType, TaxRegime } from '@/lib/companyRequisites';

type AnyDeclaration = Declaration910 | Declaration300 | Declaration200 | Declaration100;

/** Data of the latest 300.00 by period, to carry the VAT certificate over. */
const latest300 = (rows: readonly AnyDeclaration[]) => rows
  .filter((d): d is Declaration300 => d.form === '300.00')
  .sort((a, b) => b.year - a.year || b.period - a.period)[0]?.data;

/** The form a company files most often: 910.00 on the simplified regime, else 300.00 for VAT payers, else 200.00. */
function suggestedForm(regime: string | null | undefined, vatPayer: boolean): FormCode {
  return regime === 'simplified' ? '910.00' : vatPayer ? '300.00' : '200.00';
}
function currentPeriod(form: FormCode, today = new Date()) {
  const kind = FORMS[form].period;
  return kind === 'half' ? (today.getMonth() < 6 ? 1 : 2) : kind === 'quarter' ? Math.floor(today.getMonth() / 3) + 1 : 1;
}
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const FORM_HINTS: Record<FormCode, string> = {
  '910.00': 'За полугодие · СНР на основе упрощённой декларации',
  '300.00': 'За квартал · плательщики НДС',
  '200.00': 'За квартал · работодатели и ИП на ОУР',
  '100.00': 'За год · ТОО и АО на ОУР',
};

async function tracked(next: AnyDeclaration, saving: Promise<boolean>, before?: AnyDeclaration) {
  const saved = await saving;
  const step = !before ? 'created' : next.status === before.status ? 'edited' : next.status === 'submitted' ? 'submitted' : 'reopened';
  if (saved) track('declaration_saved', { form: next.form, kind: next.kind, step });
  return saved;
}

const Declarations = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [declarations, saveDeclarations, query] = useCollection<AnyDeclaration>('declarations');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<FormCode>(FORM_910);
  const [year, setYear] = useState(() => defaultTaxYear());
  const [period, setPeriod] = useState(1);
  const [kind, setKind] = useState<DeclarationKind>('regular');
  const company: Company = {
    bin_iin: profile?.bin_iin, organization_name: profile?.organization_name, entity_type: (profile?.entity_type ?? null) as EntityType | null,
    tax_regime: (profile?.tax_regime ?? null) as TaxRegime | null, vat_payer: profile?.vat_payer, director_name: profile?.director_name, oked: profile?.oked,
  };
  const openCreate = () => {
    const next = suggestedForm(profile?.tax_regime, Boolean(profile?.vat_payer));
    setForm(next); setPeriod(currentPeriod(next)); setCreating(true);
  };
  const changeForm = (next: FormCode) => { setForm(next); setPeriod(currentPeriod(next)); };

  const remove = async () => {
    if (await saveDeclarations(rows => rows.filter(row => row.id !== id))) { toast.success('Декларация удалена'); navigate('/declarations'); }
  };

  if (id) {
    const declaration = declarations.find(d => d.id === id);
    return (
      <PageContainer>
        <div className="mb-4"><Link className="text-sm underline" to="/declarations">← Все декларации</Link></div>
        {query.isLoading ? <p role="status">Загрузка…</p>
          : query.error ? <p role="alert">Не удалось загрузить декларации. <Button variant="outline" onClick={() => void query.refetch()}>Повторить</Button></p>
          : !declaration ? <p role="alert">Декларация не найдена.</p>
          : declaration.form === FORM_910
            ? <Declaration910Editor key={declaration.id + declaration.updatedAt} declaration={declaration}
                onSave={next => tracked(next, saveDeclarations(rows => rows.map(row => row.id === next.id ? { ...next, updatedAt: new Date().toISOString() } : row)), declaration)}
                onDelete={remove} />
            : <DeclarationEditor key={declaration.id + declaration.updatedAt} declaration={declaration}
                onSave={next => tracked(next as AnyDeclaration, saveDeclarations(rows => rows.map(row => row.id === next.id ? { ...next, updatedAt: new Date().toISOString() } as AnyDeclaration : row)), declaration)}
                onDelete={remove} />}
      </PageContainer>
    );
  }

  const create = async () => {
    const base = { id: crypto.randomUUID(), year, period, kind, status: 'draft' as const, updatedAt: new Date().toISOString() };
    const declaration: AnyDeclaration =
      form === '910.00' ? { ...base, form, period: period as 1 | 2, data: emptyData910(company, year) }
      : form === '300.00' ? { ...base, form, data: emptyData300(company, latest300(declarations)) }
      : form === '200.00' ? { ...base, form, data: emptyData200(company, year) }
      : { ...base, form, period: 1, data: emptyData100(company) };
    if (await tracked(declaration, saveDeclarations(rows => [declaration, ...rows]))) {
      setCreating(false);
      navigate('/declarations/' + declaration.id);
    }
  };

  return (
    <PageContainer>
      <div className="mb-6 flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Декларации</h1>
          <p className="text-sm text-muted-foreground mt-1">Формы налоговой отчётности 2026 года по данным учёта: проверьте, распечатайте и перенесите в кабинет налогоплательщика ИСНА.</p>
        </div>
        <Button disabled={query.isLoading || !!query.error} onClick={openCreate}>Новая декларация</Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4 mb-6">
        {(Object.keys(FORMS) as FormCode[]).map(code => (
          <Card key={code}>
            <CardHeader className="pb-2"><CardTitle className="text-base">{code}</CardTitle><CardDescription>{FORMS[code].name}</CardDescription></CardHeader>
            <CardContent className="text-sm text-muted-foreground">{FORM_HINTS[code]}</CardContent>
          </Card>
        ))}
      </div>
      {query.isLoading ? <p role="status">Загрузка…</p> : query.error ? (
        <p role="alert">Не удалось загрузить декларации. <Button variant="outline" onClick={() => void query.refetch()}>Повторить</Button></p>
      ) : !declarations.length ? <p>Деклараций пока нет.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="p-2">Форма</th><th className="p-2">Период</th><th className="p-2">Вид</th><th className="p-2">Статус</th><th className="p-2">Изменена</th></tr></thead>
            <tbody>
              {declarations.map(d => (
                <tr key={d.id} className="border-t">
                  <td className="p-2"><Link className="underline" to={'/declarations/' + d.id}>{d.form}</Link></td>
                  <td className="p-2">{periodLabel(d.form, d.year, d.period)}</td>
                  <td className="p-2">{DECLARATION_KINDS[d.kind]}</td>
                  <td className="p-2">{DECLARATION_STATUSES[d.status]}</td>
                  <td className="p-2">{new Date(d.updatedAt).toLocaleString('ru-RU')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новая декларация</DialogTitle>
            <DialogDescription>Форма заполняется по данным учёта за выбранный период.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="decl-form">Форма</Label>
              <Select value={form} onValueChange={v => changeForm(v as FormCode)}>
                <SelectTrigger id="decl-form"><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(FORMS) as FormCode[]).map(code => <SelectItem key={code} value={code}>{code} — {FORMS[code].name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {form === '910.00' && profile?.tax_regime && profile.tax_regime !== 'simplified' && (
              <p className="text-sm text-amber-700 dark:text-amber-400" role="note">В реквизитах указан другой налоговый режим. Форму 910.00 сдают только на СНР на основе упрощённой декларации.</p>
            )}
            {form === '300.00' && !profile?.vat_payer && (
              <p className="text-sm text-amber-700 dark:text-amber-400" role="note">Компания не отмечена плательщиком НДС. Форму 300.00 сдают плательщики НДС.</p>
            )}
            {form === '100.00' && profile?.entity_type === 'ip' && (
              <p className="text-sm text-amber-700 dark:text-amber-400" role="note">ИП сдаёт декларацию по ИПН 220.00, а не 100.00.</p>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="decl-year">Год</Label>
                <Select value={String(year)} onValueChange={v => setYear(Number(v))}>
                  <SelectTrigger id="decl-year"><SelectValue /></SelectTrigger>
                  <SelectContent>{SUPPORTED_TAX_YEARS.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {FORMS[form].period !== 'year' && (
                <div className="space-y-2">
                  <Label htmlFor="decl-period">{FORMS[form].period === 'half' ? 'Полугодие' : 'Квартал'}</Label>
                  <Select value={String(period)} onValueChange={v => setPeriod(Number(v))}>
                    <SelectTrigger id="decl-period"><SelectValue /></SelectTrigger>
                    <SelectContent>{Array.from({ length: periodCount(form) }, (_, i) => i + 1).map(p => (
                      <SelectItem key={p} value={String(p)}>{periodLabel(form, year, p).replace(` ${year}`, '')}</SelectItem>
                    ))}</SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="decl-kind">Вид декларации</Label>
              <Select value={kind} onValueChange={v => setKind(v as DeclarationKind)}>
                <SelectTrigger id="decl-kind"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(DECLARATION_KINDS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button onClick={create}>Создать</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
};

export default Declarations;
