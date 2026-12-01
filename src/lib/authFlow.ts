import type { Session } from '@supabase/supabase-js';

export const MIN_PASSWORD_LENGTH = 8;
export const RESEND_SECONDS = 60;
const PENDING_EMAIL_KEY = 'accounting-app.pending-verification';
const PENDING_EMAIL_TTL = 30 * 60 * 1000;

export function passwordIssue(password: string, confirmation: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Пароль должен содержать минимум ${MIN_PASSWORD_LENGTH} символов`;
  if (password !== confirmation) return 'Пароли не совпадают';
  return null;
}

export function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function validVerificationCode(value: string): boolean {
  return /^\d{6,10}$/.test(value.trim());
}

export function authStorage(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

type PendingVerification = { email: string; expiresAt: number; resendAt: number };
export function readPendingVerification(storage: Storage | null, now = Date.now()): PendingVerification | null {
  if (!storage) return null;
  try {
    const value = JSON.parse(storage.getItem(PENDING_EMAIL_KEY) ?? 'null');
    if (!value || typeof value.email !== 'string' || !validEmail(value.email)
      || !Number.isFinite(value.expiresAt) || value.expiresAt <= now || value.expiresAt > now + PENDING_EMAIL_TTL
      || !Number.isFinite(value.resendAt) || value.resendAt > now + RESEND_SECONDS * 1000) {
      storage.removeItem(PENDING_EMAIL_KEY);
      return null;
    }
    return value;
  } catch { return null; }
}

export function rememberPendingVerification(storage: Storage | null, email: string, now = Date.now()): void {
  if (!storage || !validEmail(email)) return;
  try {
    // This is an expiring form hint, never authorization or proof of ownership.
    storage.setItem(PENDING_EMAIL_KEY, JSON.stringify({ email: email.trim(), expiresAt: now + PENDING_EMAIL_TTL, resendAt: now + RESEND_SECONDS * 1000 }));
  } catch { /* A blocked sessionStorage must not prevent authentication. */ }
}

export function clearPendingVerification(storage: Storage | null): void {
  try { storage?.removeItem(PENDING_EMAIL_KEY); } catch { /* Storage may be disabled. */ }
}

export function hasAuthCallbackError(url: string): boolean {
  const parsed = new URL(url);
  return [parsed.searchParams, new URLSearchParams(parsed.hash.slice(1))]
    .some(params => params.has('error') || params.has('error_code') || params.has('error_description'));
}

/** The page was opened by the confirmation link of a new account. */
export function isSignupCallback(url: string): boolean {
  const params = new URLSearchParams(new URL(url).hash.slice(1));
  return params.get('type') === 'signup' && params.has('access_token');
}

export function isPasswordRecoverySession(session: Session | null, now = Date.now()): boolean {
  if (!session) return false;
  try {
    const payload = session.access_token.split('.')[1];
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    // Select the recovery UI from this session's Auth-issued AMR, including after reload.
    // This is not authorization: Auth must still validate the token on updateUser.
    return claims.sub === session.user.id && typeof claims.exp === 'number' && claims.exp * 1000 > now
      && Array.isArray(claims.amr) && claims.amr.some((entry: unknown) => typeof entry === 'object'
        && entry !== null && 'method' in entry && entry.method === 'recovery');
  } catch { return false; }
}

export function authErrorText(error: unknown, operation: 'verification' | 'resend' | 'signup' | 'recovery'): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  const status = typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 0;
  if (status === 429 || ['over_email_send_rate_limit', 'over_request_rate_limit'].includes(code)) return 'Слишком много попыток. Подождите немного и попробуйте снова.';
  if (code === 'weak_password') return 'Пароль не соответствует требованиям сервиса. Используйте более длинный и сложный пароль.';
  if (operation === 'verification') return 'Не удалось подтвердить код. Проверьте код и адрес почты. Если код истёк, запросите новое письмо.';
  if (operation === 'signup') return 'Не удалось зарегистрироваться. Проверьте данные или попробуйте войти и восстановить пароль.';
  if (operation === 'resend') return 'Не удалось отправить письмо. Проверьте адрес и попробуйте позже.';
  return 'Не удалось выполнить восстановление. Попробуйте ещё раз или запросите новую ссылку.';
}
