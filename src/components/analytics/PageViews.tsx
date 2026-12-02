import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { sectionOf, track } from '@/lib/analytics';

/** One event per opened page, with the section only: no address, record ID or query string. */
export default function PageViews() {
  const { pathname } = useLocation();
  useEffect(() => { track('page_viewed', { section: sectionOf(pathname) }); }, [pathname]);
  return null;
}
