
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { errorMessage } from '@/lib/errors';
import { trackFailure, trackRecord } from '@/lib/analytics';
import React, { useState } from "react";
import PageContainer from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import ClientTable, { ClientRow } from "@/components/clients/ClientTable";
import ClientDialog from "@/components/clients/ClientDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { useDemoSaveBlocker } from "@/contexts/demo";
import { clientIdLabel } from '@/lib/clients';

const Clients = () => {
  const { user } = useAuth();
  const [deleting, setDeleting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editClient, setEditClient] = useState<ClientRow | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [clientToDelete, setClientToDelete] = useState<ClientRow | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  // Deletion logic
  const handleDeleteClientLogic = async () => {
    if (!clientToDelete || !user || deleting) return;
    setDeleting(true);
    try {
      const { error } = await supabase.from('clients').delete().eq('id', clientToDelete.id).eq('user_id', user.id).select('id').single();
      if (error) throw error;
    trackRecord('clients', 'deleted');
    toast.success('Клиент успешно удален');
    setRefresh(r => r + 1); // rely on fresh fetch
    setClientToDelete(null);
    setIsDeleteDialogOpen(false);
    } catch(error) { trackFailure(error, 'clients'); toast.error(errorMessage(error)); } finally { setDeleting(false); }
  };
  const handleDeleteClient = useDemoSaveBlocker()(handleDeleteClientLogic);

  return (
    <PageContainer>
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Клиенты</h1>
          <div className="h-1 w-32 bg-primary mt-2"></div>
        </div>
        <Button onClick={() => { setEditClient(null); setDialogOpen(true); }} className="flex items-center gap-2">
          <Plus className="h-4 w-4" />
          <span>Добавить клиента</span>
        </Button>
      </div>
      <ClientTable
        key={refresh}
        onEdit={client => { setEditClient(client); setDialogOpen(true); }}
        onDelete={client => { setClientToDelete(client); setIsDeleteDialogOpen(true); }}
      />
      <ClientDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSaved={() => setRefresh((r) => r + 1)}
        initial={editClient}
      />

      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Удалить клиента</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            Вы уверены, что хотите удалить клиента{' '}
            <span className="font-bold">{clientToDelete?.name}</span> ({clientToDelete && clientIdLabel(clientToDelete)})?
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIsDeleteDialogOpen(false)}>Отмена</Button>
            <Button variant="destructive" disabled={deleting} onClick={handleDeleteClient}>Удалить</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
};
export default Clients;
