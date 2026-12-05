
import { useDemoMode } from '@/contexts/demo';
import { useAuth } from '@/contexts/auth';
import React, { useState, useEffect } from 'react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import ClientDialog from './ClientDialog';
import { clientIdLabel } from '@/lib/clients';

type Client = {
  id: string;
  name: string;
  bin_iin: string;
  type: string;
  country: string;
  foreign_tax_id: string;
};

interface Props {
  value: string;
  onChange: (clientName: string) => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
}

const ClientSelector: React.FC<Props> = ({
  value,
  onChange,
  label = "Клиент",
  placeholder = "Начните вводить имя или БИН/ИИН клиента",
  required = false
}) => {
  const { isDemo } = useDemoMode();
  const { user } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [filteredClients, setFilteredClients] = useState<Client[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showClientDialog, setShowClientDialog] = useState(false);
  const [refreshClients, setRefreshClients] = useState(0);

  useEffect(() => {
    let active = true;
    setClients([]);
    if (isDemo || !user) return;
    const fetchClients = async () => {
      const { data } = await supabase
        .from("clients")
        .select("id, name, bin_iin, type, country, foreign_tax_id").eq("user_id", user.id)
        .order('name');
      if (active) setClients(data || []);
    };
    fetchClients();
    return () => { active = false; };
  }, [refreshClients, isDemo, user]);

  useEffect(() => {
    if (!value.trim()) {
      setFilteredClients(clients);
    } else {
      const filtered = clients.filter(client =>
        client.name.toLowerCase().includes(value.toLowerCase()) ||
        client.bin_iin.includes(value)
      );
      setFilteredClients(filtered);
    }
  }, [value, clients]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    onChange(newValue);
    setShowDropdown(true);
  };

  const handleClientSelect = (client: Client) => {
    onChange(client.name);
    setShowDropdown(false);
  };

  const handleAddClient = () => {
    setShowClientDialog(true);
  };

  const handleClientSaved = () => {
    setRefreshClients(prev => prev + 1);
    setShowClientDialog(false);
  };

  const showAddClientCTA = value.trim() && filteredClients.length === 0;

  return (
    <>
      <div className="space-y-2 relative">
        <Label htmlFor="client">
          {label} {required && "*"}
        </Label>
        <Input
          id="client"
          value={value}
          onChange={handleInputChange}
          onFocus={() => setShowDropdown(true)}
          onBlur={() => {
            // Delay hiding to allow click on dropdown items
            setTimeout(() => setShowDropdown(false), 200);
          }}
          placeholder={placeholder}
          autoComplete="off"
          required={required}
        />
        
        {showDropdown && filteredClients.length > 0 && (
          <div className="absolute z-50 w-full bg-white border rounded-md shadow-lg max-h-40 overflow-y-auto">
            {filteredClients.map((client) => (
              <div
                key={client.id}
                className="px-3 py-2 hover:bg-gray-50 cursor-pointer"
                onMouseDown={() => handleClientSelect(client)}
              >
                <div className="font-medium">{client.name}</div>
                <div className="text-xs text-gray-500">{clientIdLabel(client)}</div>
              </div>
            ))}
          </div>
        )}

        {showAddClientCTA && (
          <div className="mt-2 p-2 bg-gray-50 rounded border border-dashed border-gray-300">
            <p className="text-sm text-gray-600 mb-2">Клиент не найден в списке</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddClient}
              className="flex items-center gap-1 text-xs"
            >
              <Plus className="h-3 w-3" />
              Добавить в список клиентов
            </Button>
          </div>
        )}
      </div>

      <ClientDialog
        open={showClientDialog}
        onClose={() => setShowClientDialog(false)}
        onSaved={handleClientSaved}
        initial={{
          type: "too",
          name: value,
          bin_iin: "",
          contact_person: "",
          email: "",
          phone: "",
          address: "",
          notes: "",
          other_type: ""
        }}
      />
    </>
  );
};

export default ClientSelector;
