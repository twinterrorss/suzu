import { createContext, useContext } from 'react';
import { toast } from 'sonner';
export const DemoModeContext = createContext({ isDemo: false, clearDemoMode: () => {} });
export const useDemoMode = () => useContext(DemoModeContext);
export function useDemoSaveBlocker() {
  const { isDemo } = useDemoMode();
  return <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A): R | undefined => {
    if (isDemo) { toast.info('В демо-режиме изменения не сохраняются'); return; }
    return fn(...args);
  };
}
