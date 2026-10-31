import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { Tables } from '@/integrations/supabase/types';
export interface AuthContextType {
  session: Session | null; user: User | null; profile: Tables<'profiles'> | null;
  loading: boolean; passwordRecovery: boolean; authLinkError: boolean; signOut: () => Promise<void>; refreshProfile: () => Promise<void>;
}
export const AuthContext = createContext<AuthContextType | undefined>(undefined);
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
