// Rebuilds public/sitemap.xml: the public pages, the help center and every help article.
// Run after help.json changes: node scripts/sitemap.mjs (tests/seo.cjs fails while it is stale).
import fs from 'node:fs';

const SITE = 'https://suzu.kz';
const help = JSON.parse(fs.readFileSync(new URL('../src/content/help.json', import.meta.url), 'utf8'));
const urls = [
  { loc: `${SITE}/` },
  { loc: `${SITE}/alternativa-1c` },
  { loc: `${SITE}/help`, lastmod: help.updated },
  ...help.categories.flatMap(c => c.articles.map(a => ({ loc: `${SITE}/help/${a.id}`, lastmod: help.updated }))),
];
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>\n    <loc>${u.loc}</loc>\n${u.lastmod ? `    <lastmod>${u.lastmod}</lastmod>\n` : ''}  </url>`).join('\n')}
</urlset>
`;
fs.writeFileSync(new URL('../public/sitemap.xml', import.meta.url), xml);
console.log(`sitemap.xml: ${urls.length} адресов`);
