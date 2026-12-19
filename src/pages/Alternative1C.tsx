import { Link } from 'react-router-dom';
import { ArrowRight, Banknote, FileCheck2, FolderInput, Globe, Receipt, Users } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import PublicLayout from '@/components/landing/PublicLayout';
import { usePageMeta } from '@/hooks/usePageMeta';

const META = {
  title: 'Бесплатная альтернатива 1С для ИП и ТОО в Казахстане — Suzu',
  description: 'Suzu — бесплатная онлайн-замена 1С для малого бизнеса в Казахстане. Перенос данных из 1С:Бухгалтерии для Казахстана 3.0 и 2.0, налоги, декларации, ЭСФ и зарплата в браузере, без лицензий и установки.',
  path: '/alternativa-1c',
};

const differences = [
  { icon: Banknote, title: 'Бесплатно', text: 'Нет лицензий, подписки и платных обновлений. Банковская карта для регистрации не нужна.' },
  { icon: Globe, title: 'Онлайн, без установки', text: 'Suzu работает в браузере на компьютере и телефоне. Программу не нужно ставить и обновлять, а базу — переносить между компьютерами.' },
  { icon: Users, title: 'Для ИП и ТОО', text: 'Общеустановленный режим и СНР на основе упрощённой декларации, для ИП — также режим мобильного приложения и крестьянские хозяйства.' },
  { icon: FileCheck2, title: 'Декларации', text: 'Формы 910.00, 200.00, 300.00 и 100.00 заполняются по данным учёта: печатная форма и файл для загрузки в кабинет ИСНА.' },
  { icon: Receipt, title: 'ЭСФ и документы', text: 'Электронные счета-фактуры по продажам, счета на оплату, договоры и доверенности с реквизитами компании.' },
  { icon: FolderInput, title: 'Перенос из 1С', text: 'Справочники, остатки и документы переносятся из выгрузки 1С, без ручного ввода. Повторы не создаются.' },
];

const fromDump = [
  'контрагенты с контактами, в том числе нерезиденты',
  'договоры с покупателями и поставщиками',
  'товары с остатками и ценами',
  'работающие сотрудники с должностью и окладом',
  'реализации, акты и поступления — в продажи и расходы',
  'банк и касса с остатком на дату начала учёта',
  'долги покупателей и поставщикам на начало учёта',
  'зарплатные ведомости, доверенности и счета на оплату',
];

const steps = [
  ['Выгрузите данные из 1С', 'В «Бухгалтерии для Казахстана» 3.0 откройте «Администрирование → Выгрузить данные для перехода в сервис» и сохраните файл data_dump.zip. Для версии 2.0 и других программ 1С сохраните списки в Excel.'],
  ['Загрузите файл в Suzu', 'В разделе «Перенос из 1С» выберите файл, организацию и дату начала учёта, обычно 1 января.'],
  ['Проверьте и перенесите', 'Перед переносом видно, что будет добавлено и что пропущено. Остатки денег и долгов встают на дату начала учёта.'],
];

const stayOn1C = [
  'нужна прямая связь с банком: в Suzu выписки не загружаются автоматически, операции вносятся вручную;',
  'в зарплате есть льготы, нерезиденты или договоры ГПХ: Suzu считает стандартного сотрудника-резидента за полный месяц;',
  'нужен учёт основных средств и амортизации: в Suzu его пока нет;',
  'декларации нужно отправлять прямо из программы: Suzu готовит файл, а отправка идёт через кабинет ИСНА.',
];

const questions = [
  ['Suzu полностью заменит 1С?', 'Для многих небольших компаний — да: продажи и расходы, счета, зарплата, ЭСФ и стандартные декларации есть в Suzu. Если вам нужно что-то из списка выше, пока удобнее оставить эти участки в 1С.'],
  ['Сколько стоит переход?', 'Нисколько. Suzu бесплатен, перенос данных из 1С тоже.'],
  ['Что будет с данными в 1С?', 'Ничего: Suzu только читает файл выгрузки, сама база 1С не меняется. Вы можете продолжать работать в 1С, пока проверяете Suzu.'],
  ['Можно попробовать до переноса?', 'Да. Демо открывается без регистрации и показывает все разделы на примере данных.'],
];

export default function Alternative1C() {
  usePageMeta(META);
  return <PublicLayout>
    <section className="gradient-primary px-6 pb-20 pt-36 text-white sm:pb-24 sm:pt-44">
      <div className="mx-auto max-w-4xl text-center">
        <h1 className="text-4xl font-bold leading-tight sm:text-5xl">Бесплатная альтернатива 1С для бизнеса в Казахстане</h1>
        <p className="mx-auto mb-8 mt-6 max-w-2xl text-lg leading-relaxed text-white/90 sm:text-xl">Suzu — онлайн-бухгалтерия для ИП и ТОО. Перенесите данные из 1С без ручного ввода и ведите учёт, налоги и зарплату в браузере, без лицензий и установки.</p>
        <div className="flex flex-col items-stretch justify-center gap-4 sm:flex-row">
          <Button asChild size="lg" className="bg-white text-primary hover:bg-white/90"><Link to="/signup">Перейти бесплатно <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
          <Button asChild size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white"><Link to="/dashboard?demo=1">Посмотреть демо</Link></Button>
        </div>
      </div>
    </section>

    <section className="px-6 py-16 sm:py-20">
      <div className="mx-auto max-w-6xl">
        <h2 className="mb-10 text-center text-3xl font-bold">Чем Suzu отличается от 1С</h2>
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">{differences.map(({ icon: Icon, title, text }) => <article key={title} className="rounded-2xl border bg-card p-7 shadow-sm">
          <Icon className="mb-5 h-7 w-7 text-primary" /><h3 className="mb-3 text-xl font-semibold">{title}</h3><p className="leading-relaxed text-muted-foreground">{text}</p>
        </article>)}</div>
      </div>
    </section>

    <section className="bg-primary/5 px-6 py-16">
      <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-2">
        <div>
          <h2 className="mb-4 text-3xl font-bold">Что переносится из 1С</h2>
          <p className="mb-5 text-lg leading-relaxed text-muted-foreground">Из «1С:Бухгалтерии для Казахстана» 3.0 через файл data_dump.zip:</p>
          <ul className="space-y-2 text-lg">{fromDump.map(item => <li key={item} className="flex gap-3"><span className="mt-2.5 h-2 w-2 shrink-0 rounded-full bg-primary" />{item}</li>)}</ul>
          <p className="mt-5 leading-relaxed text-muted-foreground">Из версии 2.0 и других программ 1С через таблицы Excel переносятся контрагенты, товары с остатками и сотрудники.</p>
        </div>
        <div>
          <h2 className="mb-4 text-3xl font-bold">Как перейти с 1С</h2>
          <ol className="space-y-5">{steps.map(([title, text], index) => <li key={title} className="flex gap-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground">{index + 1}</span>
            <div><h3 className="text-lg font-semibold">{title}</h3><p className="leading-relaxed text-muted-foreground">{text}</p></div>
          </li>)}</ol>
          <Link to="/help/import-1c" className="mt-6 inline-flex items-center gap-2 font-medium text-primary hover:underline">Подробная инструкция по переносу <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </div>
    </section>

    <section className="px-6 py-16">
      <div className="mx-auto max-w-3xl">
        <h2 className="mb-4 text-3xl font-bold">Когда лучше пока остаться на 1С</h2>
        <p className="mb-4 text-lg leading-relaxed text-muted-foreground">Честно о том, чего в Suzu ещё нет. Оставьте 1С, если:</p>
        <ul className="list-disc space-y-2 pl-6 text-lg leading-relaxed">{stayOn1C.map(item => <li key={item}>{item}</li>)}</ul>
        <Link to="/help/limitations" className="mt-6 inline-flex items-center gap-2 font-medium text-primary hover:underline">Все ограничения Suzu <ArrowRight className="h-4 w-4" /></Link>
      </div>
    </section>

    <section className="px-6 pb-16"><div className="mx-auto max-w-3xl">
      <h2 className="mb-8 text-center text-3xl font-bold">Вопросы о переходе с 1С</h2>
      <Accordion type="single" collapsible>{questions.map(([question, answer], index) => <AccordionItem key={question} value={String(index)}><AccordionTrigger className="text-left">{question}</AccordionTrigger><AccordionContent forceMount className="leading-relaxed text-muted-foreground [[data-state=closed]>&]:hidden">{answer}</AccordionContent></AccordionItem>)}</Accordion>
      <div className="mt-10 text-center"><Button asChild size="lg"><Link to="/signup">Начать бесплатно <ArrowRight className="ml-2 h-4 w-4" /></Link></Button></div>
    </div></section>
  </PublicLayout>;
}
