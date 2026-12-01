import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { analyticsConsent, analyticsEnabled, setAnalyticsConsent, type Consent } from '@/lib/analytics';

/** Asks once per browser. Nothing is sent before the answer, and both answers are equally easy to give. */
export default function AnalyticsConsent() {
  const { pathname } = useLocation();
  const [answered, setAnswered] = useState(false);
  const ref = useRef<HTMLElement>(null);
  // The privacy page has its own switch, and an answer given there counts as well.
  const visible = analyticsEnabled() && !answered && pathname !== '/privacy' && analyticsConsent() === null;
  // Room to scroll the end of the page out from under the notice, so it never blocks a button.
  useEffect(() => {
    if (!visible || !ref.current) return;
    document.body.style.paddingBottom = `${ref.current.offsetHeight + 96}px`;
    return () => { document.body.style.paddingBottom = ''; };
  }, [visible]);
  if (!visible) return null;
  const answer = (value: Consent) => { setAnalyticsConsent(value); setAnswered(true); };
  return (
    <section ref={ref} role="region" aria-label="Согласие на аналитику"
      className="fixed inset-x-2 bottom-20 z-40 rounded-xl border bg-background p-4 text-sm text-foreground shadow-xl md:left-[17rem] md:right-auto md:w-[380px] lg:bottom-4 print:hidden">
      <p>Можно отмечать, какими функциями Suzu вы пользуетесь? Это помогает улучшать приложение. Суммы, имена, ИИН/БИН и введённые тексты не передаются. <Link to="/privacy" className="text-primary underline">Подробнее</Link></p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="outline" onClick={() => answer('granted')}>Разрешить</Button>
        <Button size="sm" variant="outline" onClick={() => answer('denied')}>Отказаться</Button>
      </div>
    </section>
  );
}
