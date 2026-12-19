import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigationType, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bot, ExternalLink, Search } from 'lucide-react';
import Logo from '@/components/layout/Logo';
import PageContainer from '@/components/layout/PageContainer';
import { OPEN_ASSISTANT_EVENT } from '@/components/assistant/events';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth';
import { track, yesNo, type HelpPlace, type HelpState } from '@/lib/analytics';
import { useDemoMode } from '@/contexts/demo';
import { usePageMeta } from '@/hooks/usePageMeta';
import { HELP, HELP_ARTICLES, articlesForSection, findArticle, helpBlocks, searchHelp, type HelpArticle } from '@/content/help';

const from = (helpFrom: HelpPlace): HelpState => ({ helpFrom });

const askAssistant = (question?: string) => window.dispatchEvent(new CustomEvent(OPEN_ASSISTANT_EVENT, { detail: question }));

/** Signed-in users see help inside the app; everyone else gets a public page with a short header. */
function HelpLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { isDemo } = useDemoMode();
  if (isDemo || user?.email_confirmed_at) return <PageContainer>{children}</PageContainer>;
  return <div className="min-h-screen bg-gray-50">
    <header className="border-b bg-background">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Link to="/" className="flex items-center gap-2 text-xl font-semibold"><Logo />Suzu</Link>
        <nav className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm"><Link to="/signin">Войти</Link></Button>
          <Button asChild size="sm"><Link to="/signup">Создать аккаунт</Link></Button>
        </nav>
      </div>
    </header>
    <main className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">{children}</main>
  </div>;
}

function ArticleLink({ article, place }: { article: HelpArticle; place: HelpPlace }) {
  return <Link to={`/help/${article.id}`} state={from(place)} className="block rounded-md px-3 py-2 hover:bg-muted">
    <span className="font-medium">{article.title}</span>
    <span className="block text-sm text-muted-foreground">{article.summary}</span>
  </Link>;
}

function ArticleBody({ article }: { article: HelpArticle }) {
  return <div className="space-y-3 leading-relaxed">{helpBlocks(article.body).map((block, index) => {
    if (block.kind === 'p') return <p key={index}>{block.text}</p>;
    const List = block.kind;
    return <List key={index} className={block.kind === 'ul' ? 'list-disc space-y-1 pl-6' : 'list-decimal space-y-1 pl-6'}>
      {block.items.map((item, i) => <li key={i}>{item}</li>)}
    </List>;
  })}</div>;
}

function ArticleView({ article }: { article: NonNullable<ReturnType<typeof findArticle>> }) {
  const index = HELP_ARTICLES.findIndex(a => a.id === article.id);
  const previous = HELP_ARTICLES[index - 1], next = HELP_ARTICLES[index + 1];
  const siblings = article.category.articles.filter(a => a.id !== article.id);
  return <article className="space-y-6">
    <nav className="text-sm text-muted-foreground" aria-label="Путь"><Link to="/help" state={from('menu')} className="hover:underline">Помощь</Link> / {article.category.title}</nav>
    <div className="space-y-2">
      <h1 className="text-3xl font-bold tracking-tight">{article.title}</h1>
      <p className="text-lg text-muted-foreground">{article.summary}</p>
    </div>
    <div className="rounded-lg border bg-background p-5 sm:p-6"><ArticleBody article={article} /></div>
    <div className="flex flex-wrap gap-2">
      {article.route && <Button asChild><Link to={article.route}><ExternalLink className="h-4 w-4" />Открыть раздел</Link></Button>}
      <Button variant="outline" onClick={() => askAssistant(`${article.title}: `)}><Bot className="h-4 w-4" />Спросить ИИ чат</Button>
    </div>
    {siblings.length > 0 && <section className="space-y-2">
      <h2 className="text-lg font-semibold">Ещё в разделе «{article.category.title}»</h2>
      <div className="grid gap-1 sm:grid-cols-2">{siblings.map(a => <ArticleLink key={a.id} article={a} place="related" />)}</div>
    </section>}
    <div className="flex justify-between gap-4 border-t pt-4 text-sm">
      {previous ? <Link to={`/help/${previous.id}`} state={from('next')} className="inline-flex items-center gap-1 hover:underline"><ArrowLeft className="h-4 w-4" />{previous.title}</Link> : <span />}
      {next && <Link to={`/help/${next.id}`} state={from('next')} className="inline-flex items-center gap-1 text-right hover:underline">{next.title}<ArrowRight className="h-4 w-4" /></Link>}
    </div>
  </article>;
}

// Survives a remount of the page, so one visit is one event.
let seenPage = '';

export default function Help() {
  const { articleId } = useParams();
  const location = useLocation();
  const navigation = useNavigationType();
  const [query, setQuery] = useState('');
  const [params] = useSearchParams();
  const article = findArticle(articleId);
  const section = useMemo(() => articleId ? [] : articlesForSection(params.get('for')), [articleId, params]);
  const results = useMemo(() => searchHelp(query), [query]);
  const searching = query.trim().length > 1;

  useEffect(() => { setQuery(''); window.scrollTo({ top: 0 }); }, [articleId]);
  // One event per search the reader stopped typing, not per key; the words themselves are not sent.
  const found = results.length > 0;
  useEffect(() => {
    if (!searching) return;
    const timer = setTimeout(() => track('search_used', { section: 'help', found: yesNo(found) }), 1500);
    return () => clearTimeout(timer);
  }, [query, searching, found]);
  usePageMeta(article
    ? { title: `${article.title} — помощь Suzu`, description: article.summary, path: `/help/${article.id}` }
    : { title: 'Центр помощи Suzu — бесплатная бухгалтерская программа', description: 'Инструкции по Suzu: регистрация, перенос из 1С, продажи и расходы, зарплата, налоги, декларации и ЭСФ для ИП и ТОО в Казахстане.', path: '/help' });

  // One event per page shown; the redirect below is not a page. The state names the place the reader came from.
  const redirected = section.length === 1;
  const state = location.state as Partial<HelpState> | null;
  useEffect(() => {
    if (redirected || seenPage === location.key) return;
    seenPage = location.key;
    // Going back or reloading shows a page that has been counted already.
    if (navigation === 'POP' && location.key !== 'default') return;
    track('help_opened', { article: article?.id ?? (articleId ? 'not-found' : 'help-center'), from: state?.helpFrom ?? 'other', section: state?.helpSection });
  }, [redirected, navigation, location.key, article, articleId, state]);

  if (redirected) return <Navigate to={`/help/${section[0].id}`} state={location.state} replace />;

  return <HelpLayout>
    <div className="grid gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="hidden lg:block">
        <nav className="sticky top-20 max-h-[calc(100vh-6rem)] space-y-4 overflow-y-auto text-sm" aria-label="Разделы помощи">
          {HELP.categories.map(category => <div key={category.id}>
            <p className="mb-1 font-semibold">{category.title}</p>
            <ul className="space-y-0.5 border-l">{category.articles.map(a => <li key={a.id}>
              <Link to={`/help/${a.id}`} state={from('menu')} className={`-ml-px block border-l py-1 pl-3 hover:text-foreground ${a.id === articleId ? 'border-primary font-medium text-primary' : 'border-transparent text-muted-foreground'}`}>{a.title}</Link>
            </li>)}</ul>
          </div>)}
        </nav>
      </aside>

      <div className="min-w-0 space-y-6">
        <div className="space-y-3">
          {!article && <div>
            <h1 className="text-3xl font-bold tracking-tight">Центр помощи</h1>
            <p className="mt-1 text-muted-foreground">Все возможности Suzu: как вести продажи и расходы, считать налоги и зарплату, готовить декларации, договоры и ЭСФ.</p>
          </div>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Поиск по статьям, например «НДС» или «декларация 910»" aria-label="Поиск по статьям" className="pl-9" />
            </div>
            <Button variant="outline" onClick={() => askAssistant(query.trim() || undefined)}><Bot className="h-4 w-4" />Спросить ИИ чат</Button>
          </div>
        </div>

        {searching ? <section className="space-y-2" aria-live="polite">
          <h2 className="text-lg font-semibold">{results.length ? `Найдено: ${results.length}` : 'Ничего не найдено'}</h2>
          {results.length
            ? <div className="rounded-lg border bg-background p-2">{results.map(a => <ArticleLink key={a.id} article={a} place="search" />)}</div>
            : <p className="text-muted-foreground">Попробуйте другое слово или <button type="button" className="text-primary underline" onClick={() => askAssistant(query.trim())}>спросите ИИ чат</button>.</p>}
        </section>
          : article ? <ArticleView article={article} />
          : <>
            {articleId && <p className="rounded-md bg-amber-50 p-3 text-amber-900">Статья не найдена. Выберите тему ниже.</p>}
            {section.length > 1 && <section className="rounded-lg border border-primary/40 bg-background p-4">
              <h2 className="mb-2 px-3 text-lg font-semibold">По этому разделу</h2>
              <div className="grid gap-1 sm:grid-cols-2">{section.map(a => <ArticleLink key={a.id} article={a} place="list" />)}</div>
            </section>}
            <div className="grid gap-4 md:grid-cols-2">{HELP.categories.map(category =>
              <section key={category.id} className="rounded-lg border bg-background p-4">
                <h2 className="mb-2 px-3 text-lg font-semibold">{category.title}</h2>
                <div className="space-y-1">{category.articles.map(a => <ArticleLink key={a.id} article={a} place="list" />)}</div>
              </section>)}
            </div>
          </>}
      </div>
    </div>
  </HelpLayout>;
}
