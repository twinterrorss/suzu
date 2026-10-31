import { useEffect } from 'react';
declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[][];
  }
}
export function GoogleAnalytics({ trackingId }: { trackingId: string }) {
  useEffect(() => {
    if (!/^G-[A-Z0-9]+$/.test(trackingId)) return;
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(trackingId);
    window.dataLayer ??= [];
    window.gtag ??= (...args: unknown[]) => { window.dataLayer!.push(args); };
    window.gtag('js', new Date());
    window.gtag('config', trackingId);
    document.head.appendChild(script);
    return () => script.remove();
  }, [trackingId]);
  return null;
}
