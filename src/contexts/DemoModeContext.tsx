import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DemoModeContext } from './demo';
import { DEMO_STORAGE_KEY, demoEnabled, resetDemoMode } from '@/lib/demo';
export function DemoModeProvider({ children }: { children: ReactNode }) {
  const [isDemo, setIsDemo] = useState(demoEnabled);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const reset = () => setIsDemo(false);
    window.addEventListener('accounting-app:demo-reset', reset);
    return () => window.removeEventListener('accounting-app:demo-reset', reset);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('demo') === '1') {
      sessionStorage.setItem(DEMO_STORAGE_KEY, '1'); setIsDemo(true); params.delete('demo');
      navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);
  return <DemoModeContext.Provider value={{ isDemo, clearDemoMode: resetDemoMode }}>{children}</DemoModeContext.Provider>;
}
