import { track } from '@/lib/analytics';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { authErrorText, MIN_PASSWORD_LENGTH, passwordIssue } from '@/lib/authFlow';

export default function ResetPassword() {
  const { passwordRecovery, loading, authLinkError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [issue, setIssue] = useState('');
  const [message, setMessage] = useState('');
  const [requestNewLink, setRequestNewLink] = useState(false);
  const navigate = useNavigate();
  const canSetPassword = passwordRecovery && !authLinkError && !requestNewLink;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || loading) return;
    setIssue(''); setMessage('');
    if (canSetPassword) {
      const passwordError = passwordIssue(password, confirmation);
      if (passwordError) { setIssue(passwordError); return; }
    }
    inFlight.current = true; setBusy(true);
    try {
      if (canSetPassword) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        track('password_changed', { from: 'reset' });
        toast.success('Пароль изменён');
        navigate('/dashboard', { replace: true });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
        if (error) throw error;
        track('password_reset_requested');
        setMessage('Если аккаунт существует, письмо для восстановления отправлено. Проверьте также папку «Спам».');
      }
    } catch (error) { setIssue(authErrorText(error, 'recovery')); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return <main className="min-h-screen flex items-center justify-center p-6">
    <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-xl border bg-background p-6">
      <h1 className="text-2xl font-semibold">Восстановление пароля</h1>
      {authLinkError && <p role="alert">Ссылка восстановления недействительна или истекла. Запросите новое письмо.</p>}
      {canSetPassword ? <>
        <Label htmlFor="password">Новый пароль</Label><Input id="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={password} onChange={event => setPassword(event.target.value)} />
        <Label htmlFor="confirmation">Повторите пароль</Label><Input id="confirmation" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={confirmation} onChange={event => setConfirmation(event.target.value)} />
      </> : <>
        <p className="text-sm text-muted-foreground">Введите почту аккаунта и откройте новую ссылку из письма для смены пароля.</p>
        <Label htmlFor="email">Email</Label><Input id="email" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} />
      </>}
      {issue && <p role="alert" className="text-destructive">{issue}</p>}
      {message && <p role="status">{message}</p>}
      <Button disabled={busy || loading} type="submit">{busy ? 'Подождите…' : canSetPassword ? 'Сохранить пароль' : 'Отправить письмо'}</Button>
      {canSetPassword && <button type="button" className="block text-primary" disabled={busy} onClick={() => { setRequestNewLink(true); setPassword(''); setConfirmation(''); setIssue(''); }}>Запросить новую ссылку</button>}
      <Link className="block text-primary" to="/signin">Вернуться ко входу</Link>
    </form>
  </main>;
}
