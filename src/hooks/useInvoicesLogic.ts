
import { useAuth } from '@/contexts/auth';
import { invoiceKey } from '@/lib/queryKeys';
import { errorMessage } from '@/lib/errors';
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { trackFailure, trackRecord } from "@/lib/analytics";
import { useDemoMode } from "@/contexts/demo";
import { toast } from "@/hooks/use-toast";

export type Invoice = {
  id: string;
  number: string;
  client: string;
  date: string;
  due_date: string | null;
  amount: number;
  status: string;
  vat_rate?: string | null;
  vat_amount?: number | null;
  created_at: string | null;
  updated_at: string | null;
};

const DEMO_INVOICES: Invoice[] = [
  {
    id: "demo-invoice-1",
    number: "СЧ-2024-001",
    client: "ТОО 'Демо Клиент 1'",
    date: "2024-06-10",
    due_date: "2024-06-25",
    amount: 250000,
    status: "Оплачен",
    created_at: null,
    updated_at: null,
  },
  {
    id: "demo-invoice-2",
    number: "СЧ-2024-002",
    client: "ИП 'Тестов'",
    date: "2024-06-12",
    due_date: "2024-06-27",
    amount: 78000,
    status: "Не оплачен",
    created_at: null,
    updated_at: null,
  },
  {
    id: "demo-invoice-3",
    number: "СЧ-2024-003",
    client: "TOO Бизнес KZ",
    date: "2024-06-15",
    due_date: null,
    amount: 430000,
    status: "Не оплачен",
    created_at: null,
    updated_at: null,
  },
];

const fetchInvoices = async (userId: string, signal: AbortSignal): Promise<Invoice[]> => {
  const { data, error } = await supabase
    .from("invoices")
    .select("*").eq("user_id", userId).abortSignal(signal)
    .order("date", { ascending: false });
  if (error) throw error;
  return data ?? [];
};

// Enhanced updateInvoiceStatus for demo mode feedback
const updateInvoiceStatus = async ({
  id,
  status,
  isDemo,
  userId,
}: {
  id: string;
  status: string;
  isDemo?: boolean;
  userId: string;
}) => {
  if (isDemo) {
    toast({
      title: "Демо-режим",
      description: "В демо-режиме изменения не сохраняются",
    });
    // Simulate "success" for UI without saving
    return { id, status };
  }
  const { error } = await supabase
    .from("invoices")
    .update({ status })
    .eq("id", id).eq("user_id", userId).select("id").single();
  if (error) throw error;
  trackRecord("invoices", "updated");
  return { id, status };
};

export function useInvoices() {
  const { isDemo } = useDemoMode();

  const { user } = useAuth();
  return useQuery({
    queryKey: invoiceKey(user?.id, isDemo),
    enabled: isDemo || Boolean(user),
    queryFn: async ({ signal }) => isDemo ? DEMO_INVOICES : fetchInvoices(user!.id, signal),
  });
}

export function useUpdateInvoiceStatus() {
  const queryClient = useQueryClient();
  const { isDemo } = useDemoMode();
  const { user } = useAuth();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateInvoiceStatus({ id, status, isDemo, userId: user?.id ?? "" }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: invoiceKey(user?.id, isDemo) }),
    onError: (error) => { trackFailure(error, "invoice"); toast({ title: "Изменения не сохранены", description: errorMessage(error), variant: "destructive" }); },
  });
}
