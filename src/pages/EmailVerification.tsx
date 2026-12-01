import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/auth';
import { track } from '@/lib/analytics';
import { authErrorText, authStorage, clearPendingVerification, readPendingVerification, rememberPendingVerification, RESEND_SECONDS, validEmail, validVerificationCode } from '@/lib/authFlow';

export default function EmailVerification() {
  const { user, loading, authLinkError } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [pending] = useState(() => readPendingVerification(authStorage()));
  const [email, setEmail] = useState(() => {
    const stateEmail: unknown = location.state?.email;
    return user?.email ?? (typeof stateEmail === 'string' && validEmail(stateEmail) ? stateEmail : pending?.email ?? '');
  });
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [message, setMessage] = useState('');
  const [issue, setIssue] = useState('');
  const [resendAt, setResendAt] = useState(pending?.resendAt ?? 0);
  const [now, setNow] = useState(Date.now());
  const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const targetEmail = user?.email ?? email;

  useEffect(() => {
    if (remaining === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [remaining]);

  useEffect(() => {
    if (user?.email_confirmed_at) clearPendingVerification(authStorage());
  }, [user?.email_confirmed_at]);

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    setIssue(''); setMessage('');
    if (!validEmail(targetEmail)) { setIssue('Укажите адрес, который вы использовали при регистрации.'); return; }
    if (!validVerificationCode(otp)) { setIssue('Введите код из письма: от 6 до 10 цифр.'); return; }
    inFlight.current = true; setBusy(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: targetEmail.trim(), token: otp.trim(), type: 'signup' });
      if (error) throw error;
      if (!data.user?.email_confirmed_at) { setIssue('Подтверждение ещё не завершено. Запросите новое письмо.'); return; }
      track('email_confirmed', { method: 'code' });
      clearPendingVerification(authStorage());
      navigate(data.session ? '/dashboard' : '/signin', { replace: true });
    } catch (error) { setIssue(authErrorText(error, 'verification')); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function resend() {
    if (inFlight.current || Date.now() < resendAt) return;
    setIssue(''); setMessage('');
    if (!validEmail(targetEmail)) { setIssue('Укажите адрес, который вы использовали при регистрации.'); return; }
    inFlight.current = true; setBusy(true);
    const sentAt = Date.now();
    setNow(sentAt); setResendAt(sentAt + RESEND_SECONDS * 1000);
    rememberPendingVerification(authStorage(), targetEmail, sentAt);
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: targetEmail.trim(), options: { emailRedirectTo: `${window.location.origin}/verify-email` } });
      if (error) throw error;
      setMessage('Если аккаунт ожидает подтверждения, письмо отправлено. Проверьте также папку «Спам».');
    } catch (error) { setIssue(authErrorText(error, 'resend')); }
    finally { inFlight.current = false; setBusy(false); }
  }

  if (loading) return <p className="p-6">Загрузка…</p>;
  if (user?.email_confirmed_at) return <Navigate to="/dashboard" replace />;

  return <main className="min-h-screen flex items-center justify-center bg-background p-4">
    <Card className="w-full max-w-md">
      <CardHeader><CardTitle>Подтвердите вашу почту</CardTitle><CardDescription>Откройте ссылку из письма или введите присланный код. Вход до подтверждения не требуется.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={verify} className="space-y-4">
          {authLinkError && <p role="alert">Ссылка подтверждения недействительна или истекла. Запросите новое письмо.</p>}
          <div className="space-y-2"><Label htmlFor="verification-email">Электронная почта</Label><Input id="verification-email" type="email" autoComplete="email" required readOnly={Boolean(user?.email)} value={targetEmail} onChange={event => setEmail(event.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="otp">Код подтверждения</Label><Input id="otp" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,10}" maxLength={10} value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, ''))} /></div>
          {issue && <p role="alert" className="text-destructive">{issue}</p>}
          {message && <p role="status">{message}</p>}
          <Button type="submit" disabled={busy} className="w-full">{busy ? 'Подождите…' : 'Подтвердить'}</Button>
        </form>
      </CardContent>
      <CardFooter className="flex-col gap-3">
        <Button type="button" variant="outline" className="w-full" disabled={busy || remaining > 0} onClick={resend}>{remaining > 0 ? `Отправить повторно через ${remaining} с` : 'Отправить повторно'}</Button>
        <Link to="/signin" className="text-primary">Вернуться ко входу</Link>
      </CardFooter>
    </Card>
  </main>;
}
