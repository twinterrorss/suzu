import {useAuth} from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { errorMessage } from '@/lib/errors';
import { trackFailure, trackRecord } from '@/lib/analytics';
import { toast } from 'sonner';

import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { nativeSelectClass } from '@/components/ui/native-controls';
import { clientIdError, isNonresident } from '@/lib/clients';

type Client = {
  id?: string;
  type: string;
  name: string;
  bin_iin: string;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  other_type?: string | null;
  country?: string;
  foreign_tax_id?: string;
};

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  initial?: Client | null;
}

const TYPE_OPTIONS = [
  { value: "too", label: "ТОО (Товарищество с ограниченной ответственностью)" },
  { value: "ip", label: "ИП (Индивидуальный предприниматель)" },
  { value: "ao", label: "АО (Акционерное общество)" },
  { value: "private", label: "Частное лицо" },
  { value: "other", label: "Другое" }
];

const ClientDialog: React.FC<Props> = ({ open, onClose, onSaved, initial }) => {
  const [client, setClient] = useState<Client>(
    initial || {
      type: "too",
      name: "",
      bin_iin: "",
      contact_person: "",
      email: "",
      phone: "",
      address: "",
      notes: "",
      other_type: ""
    }
  );
  const { isDemo } = useDemoMode();
  const {user:currentUser}=useAuth();
  const [nonresident, setNonresident] = useState(false);
  useEffect(() => {
    if (!open) return;
    setClient(initial ? {...initial} : { type: 'too', name: '', bin_iin: '', other_type: '' });
    setNonresident(Boolean(initial && isNonresident(initial)));
  }, [open, initial]);
  const [loading, setLoading] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setClient((prev) => ({ ...prev, [name]: value }));
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    const owner=currentUser?.id;
    if (isDemo) { toast.info('В демо-режиме изменения не сохраняются'); return; }
    const idError = clientIdError({ ...client, bin_iin: client.bin_iin.trim() }, nonresident);
    if (!client.name.trim()) { toast.error('Укажите название или ФИО'); return; }
    if (idError) { toast.error(idError); return; }
    setLoading(true);
    try {

    const user = await supabase.auth.getUser();
    const user_id = user.data?.user?.id;
    if (!user_id || user_id !== owner) {
      setLoading(false);
      alert("Не удалось получить пользователя. Войдите заново.");
      return;
    }

    const saveClient = {
      ...client,
      bin_iin: client.bin_iin.trim(),
      country: nonresident ? client.country! : 'KZ',
      foreign_tax_id: nonresident ? (client.foreign_tax_id ?? '').trim() : '',
      other_type: client.other_type ?? '',
      user_id,
      updated_at: new Date().toISOString()
    };

    if (client.type !== "other") {
      saveClient.other_type = ""; // Clear custom if not on 'other'
    }

    if (client.id) {
      // Edit
      const { error } = await supabase.from('clients').update(saveClient).eq('id', client.id).eq('user_id', user_id).select('id').single();
      if (error) throw error;
      trackRecord('clients', 'updated');
    } else {
      // Add
      const { error } = await supabase.from('clients').insert([saveClient]).select('id').single();
      if (error) throw error;
      trackRecord('clients', 'created');
    }
    setLoading(false);
    onSaved();
    onClose();
    toast.success('Клиент сохранён');
    } catch (error) { trackFailure(error, 'clients'); toast.error(errorMessage(error)); } finally { setLoading(false); }
  }

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{client.id ? "Редактировать клиента" : "Добавить клиента"}</DialogTitle>
          <DialogDescription>
            Укажите всю необходимую информацию о клиенте для дальнейшей работы с счетами и продажами.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div>
            <Label htmlFor="type">Тип</Label>
            <select
              id="type"
              name="type"
              className={nativeSelectClass}
              value={client.type}
              onChange={handleChange}
              required
            >
              {TYPE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            {client.type === "other" && (
              <Input
                id="other_type"
                name="other_type"
                value={client.other_type ?? ''}
                onChange={handleChange}
                placeholder="Укажите тип компании"
                className="mt-2"
                required
              />
            )}
          </div>
          <div>
            <Label htmlFor="name">Название / ФИО</Label>
            <Input
              id="name"
              name="name"
              required
              value={client.name}
              onChange={handleChange}
              placeholder="Название организации или ФИО"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={nonresident}
              onChange={e => { setNonresident(e.target.checked); setClient(prev => ({ ...prev, country: e.target.checked ? (isNonresident(prev) ? prev.country : '') : 'KZ' })); }}
            />
            Нерезидент Казахстана
          </label>
          <div>
            <Label htmlFor="bin_iin">БИН / ИИН</Label>
            <Input
              id="bin_iin"
              name="bin_iin"
              required={!nonresident}
              value={client.bin_iin}
              onChange={handleChange}
              inputMode="numeric"
              placeholder={nonresident ? 'Только если зарегистрирован в РК' : 'БИН или ИИН'}
            />
          </div>
          {nonresident && (
            <div className="grid grid-cols-[8rem_1fr] gap-2">
              <div>
                <Label htmlFor="country">Код страны</Label>
                <Input
                  id="country"
                  name="country"
                  required
                  maxLength={2}
                  value={client.country ?? ''}
                  onChange={e => setClient(prev => ({ ...prev, country: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') }))}
                  placeholder="RU"
                />
              </div>
              <div>
                <Label htmlFor="foreign_tax_id">Налоговый номер в стране регистрации</Label>
                <Input id="foreign_tax_id" name="foreign_tax_id" maxLength={50} value={client.foreign_tax_id ?? ''} onChange={handleChange} placeholder="ИНН, УНП и т. п." />
              </div>
            </div>
          )}
          <div>
            <Label htmlFor="contact_person">Контактное лицо</Label>
            <Input
              id="contact_person"
              name="contact_person"
              value={client.contact_person??''}
              onChange={handleChange}
              placeholder="Контактное лицо"
            />
          </div>
          <div>
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              value={client.email??''}
              onChange={handleChange}
              placeholder="Email"
            />
          </div>
          <div>
            <Label htmlFor="phone">Телефон</Label>
            <Input
              id="phone"
              name="phone"
              value={client.phone??''}
              onChange={handleChange}
              placeholder="Телефон"
            />
          </div>
          <div>
            <Label htmlFor="address">Адрес</Label>
            <Input
              id="address"
              name="address"
              value={client.address??''}
              onChange={handleChange}
              placeholder="Адрес"
            />
          </div>
          <div>
            <Label htmlFor="notes">Примечания</Label>
            <Input
              id="notes"
              name="notes"
              value={client.notes??''}
              onChange={handleChange}
              placeholder="Примечания"
            />
          </div>
          <div className="flex gap-2 justify-end">
            <Button variant="outline" type="button" onClick={onClose} disabled={loading}>Отмена</Button>
            <Button type="submit" disabled={loading}>{client.id ? "Сохранить" : "Добавить"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ClientDialog;

