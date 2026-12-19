import { useEffect } from 'react';

export const SITE_URL = 'https://suzu.kz';
/** The values of index.html, put back when a public page is left. */
export const DEFAULT_TITLE = 'Suzu — бесплатная бухгалтерская программа онлайн для ИП и ТОО в Казахстане';
export const DEFAULT_DESCRIPTION = 'Бесплатная онлайн-бухгалтерия для ИП и ТОО в Казахстане: продажи и расходы, счета, зарплата, налоги и декларации, ЭСФ. Перенос данных из 1С. Без подписки и банковской карты.';

export interface PageMeta {
  title: string;
  description: string;
  /** The address search engines should show, e.g. '/help/import-1c'. */
  path: string;
}

/** The <head> tag of a selector, created when the page has none. */
function headTag(selector: string, create: () => HTMLElement) {
  let tag = document.head.querySelector<HTMLElement>(selector);
  if (!tag) { tag = create(); document.head.appendChild(tag); }
  return tag;
}
const meta = (attr: 'name' | 'property', key: string) => headTag(`meta[${attr}="${key}"]`, () => {
  const tag = document.createElement('meta'); tag.setAttribute(attr, key); return tag;
});

/**
 * Title, description and canonical address of a public page, for search engines and link previews.
 * Leaving the page puts back the values of index.html and
 * removes the canonical address, so the app's own pages do not keep a public page's one.
 */
export function usePageMeta({ title, description, path }: PageMeta) {
  useEffect(() => {
    const canonical = () => headTag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }));
    const set = (pageTitle: string, pageDescription: string, url: string) => {
      document.title = pageTitle;
      meta('name', 'description').setAttribute('content', pageDescription);
      meta('property', 'og:title').setAttribute('content', pageTitle);
      meta('property', 'og:description').setAttribute('content', pageDescription);
      meta('property', 'og:url').setAttribute('content', url);
    };
    set(title, description, SITE_URL + path);
    canonical().setAttribute('href', SITE_URL + path);
    return () => {
      set(DEFAULT_TITLE, DEFAULT_DESCRIPTION, SITE_URL + '/');
      canonical().remove();
    };
  }, [title, description, path]);
}
