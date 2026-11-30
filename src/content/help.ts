// Help center: articles about every section of the app. The text lives in help.json so that the AI
// assistant proxy (scripts/assistant-proxy.mjs) answers from the same source; the build copies it
// to dist/help-knowledge.json.
// Body format: one string per line; "- " starts a bullet, "1. " a numbered step, anything else is a paragraph.
import data from './help.json';

export interface HelpArticle { id: string; title: string; route: string | null; summary: string; body: string[] }
export interface HelpCategory { id: string; title: string; articles: HelpArticle[] }
export interface HelpContent { updated: string; categories: HelpCategory[] }

export const HELP: HelpContent = data;
export const HELP_ARTICLES: (HelpArticle & { category: HelpCategory })[] =
  HELP.categories.flatMap(category => category.articles.map(article => ({ ...article, category })));

export const findArticle = (id: string | undefined) => HELP_ARTICLES.find(article => article.id === id) ?? null;

/** Articles for an app section: the one named after it, otherwise everything that links to it (tabbed pages have several). */
export function articlesForSection(path: string | null) {
  if (!path) return [];
  const matches = HELP_ARTICLES.filter(article => article.route === path);
  const main = matches.find(article => `/${article.id}` === path);
  return main ? [main] : matches;
}

export type HelpBlock = { kind: 'p'; text: string } | { kind: 'ul' | 'ol'; items: string[] };

/** Groups body lines into paragraphs and lists. */
export function helpBlocks(lines: string[]): HelpBlock[] {
  const blocks: HelpBlock[] = [];
  for (const line of lines) {
    const bullet = /^- (.*)$/.exec(line), step = /^\d+\. (.*)$/.exec(line);
    const kind = bullet ? 'ul' : step ? 'ol' : 'p';
    const text = (bullet ?? step)?.[1] ?? line;
    const last = blocks[blocks.length - 1];
    if (kind === 'p') blocks.push({ kind, text });
    else if (last && last.kind === kind) last.items.push(text);
    else blocks.push({ kind, items: [text] });
  }
  return blocks;
}

const normalize = (text: string) => text.toLocaleLowerCase('ru').replace(/ё/g, 'е');

/** Articles that contain every word of the query; title matches first. */
export function searchHelp(query: string) {
  const words = normalize(query).split(/[^a-zа-я0-9әғқңөұүһі.]+/i).filter(word => word.length > 1);
  if (!words.length) return [];
  return HELP_ARTICLES
    .map(article => {
      const title = normalize(article.title), text = normalize([article.summary, ...article.body, article.category.title].join(' '));
      if (!words.every(word => title.includes(word) || text.includes(word))) return null;
      return { article, score: words.filter(word => title.includes(word)).length };
    })
    .filter((hit): hit is NonNullable<typeof hit> => hit !== null)
    .sort((a, b) => b.score - a.score)
    .map(hit => hit.article);
}
