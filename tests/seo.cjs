const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const HELP = require('../src/content/help.json');

const sitemap = fs.readFileSync(path.join(__dirname, '../public/sitemap.xml'), 'utf8');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);

test('sitemap lists the landing page, «Альтернатива 1С», the help center and every help article', () => {
  const expected = ['https://suzu.kz/', 'https://suzu.kz/alternativa-1c', 'https://suzu.kz/help', ...HELP.categories.flatMap(c => c.articles.map(a => `https://suzu.kz/help/${a.id}`))];
  assert.deepEqual(locs, expected, 'sitemap.xml устарел: запустите node scripts/sitemap.mjs');
});

test('robots.txt points to the sitemap and keeps the help center open', () => {
  const robots = fs.readFileSync(path.join(__dirname, '../public/robots.txt'), 'utf8');
  assert.match(robots, /^Sitemap: https:\/\/suzu\.kz\/sitemap\.xml$/m);
  assert.doesNotMatch(robots, /^Disallow: \/help/m);
});

test('index.html carries the same title and description that usePageMeta puts back', () => {
  require('./load.cjs');
  const { DEFAULT_TITLE, DEFAULT_DESCRIPTION } = require('../src/hooks/usePageMeta.ts');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.ok(html.includes(`<title>${DEFAULT_TITLE}</title>`));
  assert.ok(html.includes(`<meta name="description" content="${DEFAULT_DESCRIPTION}" />`));
  assert.ok(html.includes(`<meta property="og:description" content="${DEFAULT_DESCRIPTION}" />`));
});
