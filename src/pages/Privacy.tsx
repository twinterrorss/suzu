import { useState } from 'react';
import { Link } from 'react-router-dom';
import Logo from '@/components/layout/Logo';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { analyticsConsent, analyticsEnabled, setAnalyticsConsent } from '@/lib/analytics';

/** What analytics collects and the switch to change the answer. Keep in step with EVENTS in lib/analytics.ts. */
export default function Privacy() {
  const [granted, setGranted] = useState(() => analyticsConsent() === 'granted');
  const change = (value: boolean) => { setAnalyticsConsent(value ? 'granted' : 'denied'); setGranted(analyticsConsent() === 'granted'); };
  return <div className="min-h-screen bg-gray-50">
    <header className="border-b bg-background">
      <div className="mx-auto flex h-16 max-w-3xl items-center px-4"><Link to="/" className="flex items-center gap-2 text-xl font-semibold"><Logo />Suzu</Link></div>
    </header>
    <main className="mx-auto max-w-3xl space-y-6 p-4 leading-relaxed sm:p-8">
      <h1 className="text-3xl font-bold tracking-tight">Аналитика в Suzu</h1>
      <p>Чтобы понимать, какие функции нужны и где что-то не получается, Suzu может отправлять отметки о действиях в сервис аналитики PostHog (серверы в Европейском союзе). Отметки отправляются только с вашего согласия. Если отказаться, приложение работает точно так же.</p>
      {analyticsEnabled()
        ? <div className="flex items-center justify-between gap-4 rounded-lg border bg-background p-4">
          <Label htmlFor="analytics-consent">Разрешить аналитику в этом браузере</Label>
          <Switch id="analytics-consent" checked={granted} onCheckedChange={change} />
        </div>
        : <p className="rounded-lg border bg-background p-4">Сейчас аналитика выключена, ничего не отправляется.</p>}
      <section className="space-y-2"><h2 className="text-xl font-semibold">Что отправляется</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>регистрация: указана ли организация; подтверждение почты: по ссылке или по коду;</li>
          <li>сохранение реквизитов: налоговый режим, форма (ТОО, АО, ИП или другая), плательщик ли НДС, впервые ли заполнены;</li>
          <li>создание продажи, расхода или счёта: оплачено или нет, ставка НДС; для продажи и расхода также привязан ли договор и сколько их примерно («2–5», «6–20»), для продажи банк или наличные, для счёта указан ли срок оплаты;</li>
          <li>создание ведомости: примерное число сотрудников и ведомостей;</li>
          <li>сохранение декларации: номер формы, вид и что сделано (создана, изменена, сдана, возвращена в черновик);</li>
          <li>создание ЭСФ: тип получателя (юрлицо, ИП, физлицо, розница, нерезидент), создан ли он из продажи, по договору или вручную, примерное число ЭСФ;</li>
          <li>открытие помощи: какая статья открыта, из какого раздела и откуда перешли (меню, поиск и другие), без текста поиска;</li>
          <li>вопрос в ИИ чат: раздел, свой вопрос, подсказка или из помощи, первый он или нет, без текста;</li>
          <li>ошибка при сохранении или в чате: раздел, что сохранялось и вид ошибки, без её текста;</li>
          <li>с каждой отметкой: время, тип устройства (телефон, планшет, компьютер) и случайный номер браузера, не связанный с вашим аккаунтом.</li>
        </ul>
      </section>
      <section className="space-y-2"><h2 className="text-xl font-semibold">Что не отправляется</h2>
        <p>Суммы, имена, email, телефоны, ИИН/БИН, номера документов, данные клиентов и сотрудников, тексты вопросов, адреса страниц, записи экрана. В демо-режиме действия в приложении не отмечаются.</p>
        <p>При отправке браузер, как и при любом запросе в интернет, соединяется с сервером PostHog со своего IP-адреса. В саму отметку Suzu адрес не записывает и определять по нему местоположение не просит.</p>
      </section>
      <section className="space-y-2"><h2 className="text-xl font-semibold">Как отказаться</h2>
        <p>Выключите переключатель выше: отметки перестанут отправляться, а случайный номер будет удалён из браузера. Согласие действует только в том браузере, где вы его дали.</p>
      </section>
    </main>
  </div>;
}
