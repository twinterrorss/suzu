import { useSyncExternalStore } from 'react';

/**
 * Whether the «Поддержка» window is open. A module-level value rather than an event, so the top bar, the AI chat
 * and the /support page can open it before the lazily loaded window has mounted.
 */
let open = false;
const listeners = new Set<() => void>();

export function setSupportOpen(value: boolean) {
  if (open === value) return;
  open = value;
  listeners.forEach(listener => listener());
}

export const openSupport = () => setSupportOpen(true);
export const isSupportOpen = () => open;

export function subscribeSupport(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useSupportOpen() {
  return useSyncExternalStore(subscribeSupport, isSupportOpen, isSupportOpen);
}
