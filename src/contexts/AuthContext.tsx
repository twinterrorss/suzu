import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { AuthContext } from './auth';
import { resetDemoMode } from '@/lib/demo';
import { errorMessage } from '@/lib/errors';
import { track } from '@/lib/analytics';
import { authStorage, clearPendingVerification, hasAuthCallbackError, isPasswordRecoverySession, isSignupCallback } from '@/lib/authFlow';
// Capture before the auth SDK consumes the callback URL. Never display provider error text or tokens.
const initialAuthLinkError = hasAuthCallbackError(window.location.href);
let confirmedByLink = isSignupCallback(window.location.href);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Tables<'profiles'> | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [authLinkError, setAuthLinkError] = useState(initialAuthLinkError);
  const owner = useRef<string>();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fetchProfile = useCallback(async (id: string) => {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
    if (owner.current !== id) return;
    if (error) { toast.error(errorMessage(error)); return; }
    setProfile(data);
  }, []);
  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    const acceptSession = (next: Session | null) => {
      if (!active) return;
      if (owner.current !== next?.user.id) {
        void queryClient.cancelQueries(); queryClient.clear(); setProfile(null);
      }
      owner.current = next?.user.id; setSession(next); setLoading(false);
      setPasswordRecovery(isPasswordRecoverySession(next));
      if (confirmedByLink && next?.user.email_confirmed_at) { confirmedByLink = false; track('email_confirmed', { method: 'link' }); }
      if (next?.user.email_confirmed_at) clearPendingVerification(authStorage());
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      receivedEvent = true; acceptSession(next);
      if (event === 'USER_UPDATED') setPasswordRecovery(false);
      if (event === 'SIGNED_OUT') { resetDemoMode(); clearPendingVerification(authStorage()); setPasswordRecovery(false); }
      if (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY') setAuthLinkError(false);
      if (event === 'PASSWORD_RECOVERY') { setPasswordRecovery(true); navigate('/reset-password', { replace: true }); }
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active || receivedEvent) return;
      if (error) setAuthLinkError(true);
      acceptSession(data.session);
    }).catch(() => { if (active && !receivedEvent) { setAuthLinkError(true); acceptSession(null); } });
    return () => { active = false; subscription.unsubscribe(); };
  }, [queryClient, navigate]);
  useEffect(() => { if (session?.user.id) void fetchProfile(session.user.id); }, [session?.user.id, fetchProfile]);
  const refreshProfile = async () => { if (session) await fetchProfile(session.user.id); };
  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) { toast.error(errorMessage(error)); return; }
    track('signed_out');
    await queryClient.cancelQueries(); queryClient.clear(); resetDemoMode(); setProfile(null); navigate('/signin');
  };
  return <AuthContext.Provider value={{ session, user: session?.user ?? null, profile, loading, passwordRecovery, authLinkError, signOut, refreshProfile }}>{children}</AuthContext.Provider>;
}
