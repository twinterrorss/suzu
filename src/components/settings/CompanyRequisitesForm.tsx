import { useEffect, useState, type ComponentProps } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { errorMessage } from '@/lib/errors';
import { track, trackFailure, yesNo } from '@/lib/analytics';
import {
  EMPTY_REQUISITES, ENTITY_TYPES, IP_ONLY_REGIMES, NO_VAT_REGIMES, TAX_REGIMES, VAT_RATE, vatThreshold,
  defaultKbe, normalizeRequisites, validateRequisites,
  type CompanyRequisites, type EntityType, type RequisitesErrors, type TaxRegime,
} from '@/lib/companyRequisites';
import { TAX_YEARS, defaultTaxYear } from '@/lib/taxYears';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type TextField = Exclude<keyof CompanyRequisites, 'entity_type' | 'tax_regime' | 'vat_payer'>;

const money = new Intl.NumberFormat('ru-RU');
const vatYear = defaultTaxYear();

const CompanyRequisitesForm = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { isDemo } = useDemoMode();
  const [form, setForm] = useState<CompanyRequisites>(EMPTY_REQUISITES);
  const [errors, setErrors] = useState<RequisitesErrors>({});
  const [busy, setBusy] = useState(false);
  // A late profile refetch must not wipe edits the user has already started.
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!profile || dirty) return;
    const loaded = { ...EMPTY_REQUISITES };
    for (const key of Object.keys(EMPTY_REQUISITES) as (keyof CompanyRequisites)[]) {
      if (profile[key] !== undefined && profile[key] !== null) (loaded as Record<string, unknown>)[key] = profile[key];
    }
    setForm(loaded);
    setErrors({});
  }, [profile, dirty]);

  const set = <K extends keyof CompanyRequisites>(key: K, value: CompanyRequisites[K]) => {
    setDirty(true);
    setForm(current => ({ ...current, [key]: value }));
    setErrors(current => ({ ...current, [key]: undefined }));
  };

  const setEntity = (entity: EntityType) => { setDirty(true); setForm(current => ({
    ...current,
    entity_type: entity,
    // Keep a manually entered КБе, otherwise suggest the resident default.
    kbe: !current.kbe || current.kbe === defaultKbe(current.entity_type) ? defaultKbe(entity) : current.kbe,
    tax_regime: current.tax_regime && IP_ONLY_REGIMES.includes(current.tax_regime) && entity !== 'ip' ? null : current.tax_regime,
  })); };

  const setRegime = (regime: TaxRegime) => { setDirty(true); setForm(current => ({
    ...current, tax_regime: regime,
    vat_payer: NO_VAT_REGIMES.includes(regime) ? false : current.vat_payer,
    vat_registration_date: NO_VAT_REGIMES.includes(regime) ? null : current.vat_registration_date,
  })); };

  const save = async () => {
    if (busy || !user) return;
    if (isDemo) { toast.info('В демо-режиме изменения не сохраняются'); return; }
    const normalized = normalizeRequisites(form);
    const found = validateRequisites(normalized);
    setErrors(found);
    if (Object.values(found).some(Boolean)) { toast.error('Проверьте выделенные поля'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.from('profiles').upsert({ id: user.id, ...normalized, updated_at: new Date().toISOString() });
      if (error) throw error;
      track('requisites_saved', { tax_regime: normalized.tax_regime, entity_type: normalized.entity_type, vat_payer: yesNo(normalized.vat_payer), first_time: yesNo(!profile?.tax_regime && !profile?.bin_iin) });
      await refreshProfile();
      setDirty(false);
      toast.success('Реквизиты компании сохранены');
    } catch (error) {
      trackFailure(error, 'requisites');
      toast.error(errorMessage(error));
    } finally { setBusy(false); }
  };

  const field = (key: TextField, label: string, props: ComponentProps<typeof Input> = {}) => (
    <div className="space-y-2">
      <Label htmlFor={key}>{label}</Label>
      <Input
        id={key} value={form[key] ?? ''} onChange={e => set(key, e.target.value)}
        aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? key + '-error' : undefined} {...props}
      />
      {errors[key] && <p id={key + '-error'} className="text-sm text-destructive">{errors[key]}</p>}
    </div>
  );

  const isIp = form.entity_type === 'ip';
  const noVat = Boolean(form.tax_regime && NO_VAT_REGIMES.includes(form.tax_regime));
  const regimes = (Object.keys(TAX_REGIMES) as TaxRegime[]).filter(regime => isIp || !IP_ONLY_REGIMES.includes(regime));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Реквизиты компании</CardTitle>
        <CardDescription>Используются в счетах, доверенностях и налоговых расчётах. Заполнять можно постепенно.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <section className="space-y-4">
          <h3 className="text-base font-semibold">Организация</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="entity_type">Организационно-правовая форма</Label>
              <Select value={form.entity_type ?? undefined} onValueChange={value => setEntity(value as EntityType)}>
                <SelectTrigger id="entity_type"><SelectValue placeholder="Выберите форму" /></SelectTrigger>
                <SelectContent>
                  {(Object.entries(ENTITY_TYPES) as [EntityType, string][]).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {field('organization_name', isIp ? 'Наименование ИП' : 'Название организации', { placeholder: isIp ? 'Иванов Иван Иванович' : 'Ромашка' })}
            {field('bin_iin', isIp ? 'ИИН' : 'БИН', { inputMode: 'numeric', maxLength: 14, placeholder: '12 цифр' })}
            {field('oked', 'Основной ОКЭД', { inputMode: 'numeric', maxLength: 5, placeholder: '62010' })}
            {field('legal_address', 'Юридический адрес', { placeholder: 'г. Алматы, ул. Абая, 1' })}
            {field('phone', 'Телефон', { type: 'tel', placeholder: '+7 700 000 00 00' })}
            {field('director_name', isIp ? 'Индивидуальный предприниматель (ФИО)' : 'Руководитель (ФИО)')}
            {field('chief_accountant_name', 'Главный бухгалтер (ФИО)')}
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-base font-semibold">Налоги</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="tax_regime">Налоговый режим</Label>
              <Select value={form.tax_regime ?? undefined} onValueChange={value => setRegime(value as TaxRegime)}>
                <SelectTrigger id="tax_regime" aria-invalid={Boolean(errors.tax_regime)}><SelectValue placeholder="Выберите режим" /></SelectTrigger>
                <SelectContent>
                  {regimes.map(regime => <SelectItem key={regime} value={regime}>{TAX_REGIMES[regime]}</SelectItem>)}
                </SelectContent>
              </Select>
              {!isIp && <p className="text-sm text-muted-foreground">Режимы мобильного приложения и для КФХ доступны только ИП.</p>}
              {errors.tax_regime && <p className="text-sm text-destructive">{errors.tax_regime}</p>}
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="vat_payer" checked={form.vat_payer} disabled={noVat && !form.vat_payer}
                onCheckedChange={checked => set('vat_payer', checked)}
              />
              <Label htmlFor="vat_payer">Плательщик НДС</Label>
            </div>
            {noVat && <p className="text-sm text-muted-foreground md:col-span-2">В этом режиме НДС не применяется: при переходе на СНР плательщика снимают с учёта по НДС.</p>}
            {form.vat_payer && field('vat_registration_date', 'Дата постановки на учёт по НДС', { type: 'date' })}
            <p className="text-sm text-muted-foreground md:col-span-2">
              В {vatYear} году ставка НДС — {VAT_RATE}%. Встать на учёт обязательно, если оборот за календарный год превысил
              10 000 МРП ({money.format(vatThreshold(vatYear))} ₸{TAX_YEARS[vatYear].status === 'draft' ? ', МРП по проекту бюджета' : ''}). Заявление подаётся в течение 5 рабочих дней со дня превышения.
            </p>
            {errors.vat_payer && <p className="text-sm text-destructive md:col-span-2">{errors.vat_payer}</p>}
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-base font-semibold">Банковские реквизиты</h3>
          <div className="grid gap-4 md:grid-cols-2">
            {field('bank_name', 'Банк', { placeholder: 'АО «Народный Банк Казахстана»' })}
            {field('bik', 'БИК', { maxLength: 11, placeholder: 'HSBKKZKX', className: 'uppercase' })}
            {field('iban', 'ИИК (IBAN)', { maxLength: 24, placeholder: 'KZ00 0000 0000 0000 0000', className: 'uppercase' })}
            {field('kbe', 'КБе', { inputMode: 'numeric', maxLength: 2, placeholder: isIp ? '19' : '17' })}
          </div>
        </section>

        <Button disabled={busy} onClick={save}>Сохранить реквизиты</Button>
      </CardContent>
    </Card>
  );
};

export default CompanyRequisitesForm;
