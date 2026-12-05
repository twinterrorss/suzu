
import { useDemoMode } from '@/contexts/demo';
import { useAuth } from '@/contexts/auth';
import { toast } from 'sonner';
import React, { useEffect, useState } from "react";
import DataTable from "@/components/ui/DataTable";
import { supabase } from "@/integrations/supabase/client";
import { clientIdLabel } from '@/lib/clients';

export type ClientRow = {
  id: string;
  type: string;
  name: string;
  bin_iin: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  created_at: string | null;
  updated_at: string | null;
  other_type?: string | null;
  country?: string;
  foreign_tax_id?: string;
};

interface Props {
  onEdit: (client: ClientRow) => void;
  onDelete?: (client: ClientRow) => void; // new prop for delete action
}

const typeDisplay = (type: string, other_type?: string | null) => {
  switch (type) {
    case "too": return "ТОО";
    case "ip": return "ИП";
    case "ao": return "АО";
    case "private": return "Частное лицо";
    case "other": return other_type || "Другое";
    default: return type;
  }
};

const columns = [
  { header: "Тип", accessorKey: "type", cell: (row: ClientRow) => typeDisplay(row.type, row.other_type) },
  { header: "Название / ФИО", accessorKey: "name" },
  { header: "БИН/ИИН", accessorKey: "bin_iin", cell: (row: ClientRow) => clientIdLabel(row) },
  { header: "Контакт", accessorKey: "contact_person" },
  { header: "Телефон", accessorKey: "phone" },
  { header: "Email", accessorKey: "email" },
  { header: "Адрес", accessorKey: "address" }
] as const;

const ClientTable: React.FC<Props> = ({ onEdit, onDelete }) => {
  const { isDemo } = useDemoMode();
  const { user } = useAuth();
  const [data, setData] = useState<ClientRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setData([]);
    if (isDemo || !user) { setLoading(false); return; }
    setLoading(true);
    (async () => {
      const res = await supabase
        .from("clients")
        .select("*").eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if (mounted) { setData(res.data || []); setLoading(false); if (res.error) toast.error(res.error.message); }
    })();
    return () => { mounted = false; };
  }, [isDemo, user]);

  if (loading) return <p className="p-4">Загрузка клиентов…</p>;
  return (
    <DataTable<ClientRow>
      data={data}
      columns={[...columns]}
      keyField="id"
      searchable
      actions={[
        {
          label: "Редактировать",
          onClick: (item: ClientRow) => onEdit(item)
        },
        ...(onDelete ? [{
          label: "Удалить",
          onClick: (item: ClientRow) => onDelete(item)
        }] : [])
      ]}
      className="bg-white"
    />
  );
};

export default ClientTable;
