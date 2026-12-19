export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

type TableShape<R, I = Partial<R>> = { Row: R; Insert: I; Update: Partial<R>; Relationships: [] };
type AccountRow = { id: string; user_id: string; account_code: string; account_name: string; account_type: string; parent_account_id: string | null; is_active: boolean; created_at: string; updated_at: string };
type CategoryRow = { id: string; user_id: string; name: string; description: string; icon: string | null; color: string | null; created_at: string; updated_at: string };
type SupportMessageRow = { id: number; user_id: string; from_admin: boolean; author_id: string | null; body: string; created_at: string; read_at: string | null };
type SupportUserRow = { user_id: string; email: string | null; full_name: string | null; organization_name: string | null };
export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.4"
  }
  public: {
    Tables: {
      user_collections: TableShape<{user_id: string; name: string; records: Json; revision: number; updated_at: string}>
      support_messages: TableShape<SupportMessageRow, never>
      expense_categories: TableShape<CategoryRow, Pick<CategoryRow, 'user_id' | 'name'> & Partial<CategoryRow>>
      chart_of_accounts: TableShape<AccountRow, Pick<AccountRow, 'user_id' | 'account_code' | 'account_name' | 'account_type'> & Partial<AccountRow>>
      audit_trail: {
        Row: {
          action: string
          changed_by: string | null
          created_at: string | null
          id: string
          new_values: Json | null
          old_values: Json | null
          record_id: string
          table_name: string
        }
        Insert: {
          action: string
          changed_by?: string | null
          created_at?: string | null
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          record_id: string
          table_name: string
        }
        Update: {
          action?: string
          changed_by?: string | null
          created_at?: string | null
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          record_id?: string
          table_name?: string
        }
        Relationships: []
      }
      clients: {
        Row: {
          address: string | null
          bin_iin: string
          contact_person: string | null
          country: string
          created_at: string | null
          email: string | null
          foreign_tax_id: string
          id: string
          name: string
          notes: string | null
          other_type?: string
          phone: string | null
          type: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          address?: string | null
          bin_iin: string
          contact_person?: string | null
          country?: string
          created_at?: string | null
          email?: string | null
          foreign_tax_id?: string
          id?: string
          name: string
          notes?: string | null
          other_type?: string
          phone?: string | null
          type: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          address?: string | null
          bin_iin?: string
          contact_person?: string | null
          country?: string
          created_at?: string | null
          email?: string | null
          foreign_tax_id?: string
          id?: string
          name?: string
          notes?: string | null
          other_type?: string
          phone?: string | null
          type?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          amount: number
          client: string
          created_at: string | null
          date: string
          due_date: string | null
          id: string
          number: string
          source1c: string | null
          status: string
          updated_at: string | null
          user_id: string
          vat_amount: number | null
          vat_rate: string | null
        }
        Insert: {
          amount: number
          client: string
          created_at?: string | null
          date: string
          due_date?: string | null
          id?: string
          number: string
          source1c?: string | null
          status?: string
          updated_at?: string | null
          user_id: string
          vat_amount?: number | null
          vat_rate?: string | null
        }
        Update: {
          amount?: number
          client?: string
          created_at?: string | null
          date?: string
          due_date?: string | null
          id?: string
          number?: string
          source1c?: string | null
          status?: string
          updated_at?: string | null
          user_id?: string
          vat_amount?: number | null
          vat_rate?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          organization_name: string | null
          entity_type: "too" | "ao" | "ip" | "other" | null
          bin_iin: string | null
          tax_regime: "general" | "simplified" | "mobile_app" | "farm" | null
          vat_registration_date: string | null
          oked: string | null
          kbe: string | null
          legal_address: string | null
          director_name: string | null
          chief_accountant_name: string | null
          phone: string | null
          bank_name: string | null
          bik: string | null
          iban: string | null
          vat_payer: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          organization_name?: string | null
          entity_type?: "too" | "ao" | "ip" | "other" | null
          bin_iin?: string | null
          tax_regime?: "general" | "simplified" | "mobile_app" | "farm" | null
          vat_registration_date?: string | null
          oked?: string | null
          kbe?: string | null
          legal_address?: string | null
          director_name?: string | null
          chief_accountant_name?: string | null
          phone?: string | null
          bank_name?: string | null
          bik?: string | null
          iban?: string | null
          vat_payer?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          organization_name?: string | null
          entity_type?: "too" | "ao" | "ip" | "other" | null
          bin_iin?: string | null
          tax_regime?: "general" | "simplified" | "mobile_app" | "farm" | null
          vat_registration_date?: string | null
          oked?: string | null
          kbe?: string | null
          legal_address?: string | null
          director_name?: string | null
          chief_accountant_name?: string | null
          phone?: string | null
          bank_name?: string | null
          bik?: string | null
          iban?: string | null
          vat_payer?: boolean
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      save_user_collection: { Args: { p_user_id: string; p_name: string; p_records: Json; p_revision: number }; Returns: number }
      get_chart_of_accounts: { Args: { p_user_id: string }; Returns: AccountRow[] }
      is_app_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      send_support_message: { Args: { p_body: string; p_user_id?: string }; Returns: SupportMessageRow }
      mark_support_read: { Args: { p_user_id?: string }; Returns: number }
      support_unread_count: { Args: Record<PropertyKey, never>; Returns: number }
      admin_support_conversations: { Args: Record<PropertyKey, never>; Returns: (SupportUserRow & { last_body: string; last_from_admin: boolean; last_at: string; unread: number })[] }
      admin_find_users: { Args: { p_query: string }; Returns: SupportUserRow[] }
      get_audit_trail: {
        Args: {
          p_record_filter?: string
          p_table_filter?: string
          p_user_id: string
        }
        Returns: {
          action: string
          changed_by: string
          created_at: string
          id: string
          new_values: Json
          old_values: Json
          record_id: string
          table_name: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
