import { BarChart3, FileText, Package, Users, Wallet, Calculator } from 'lucide-react';

const features = [
  { icon: Wallet, title: 'Продажи и расходы', text: 'Записывайте операции, суммы, категории и статусы оплаты. Находите записи за нужный период.' },
  { icon: FileText, title: 'Счета и клиенты', text: 'Храните реквизиты клиентов, создавайте счета на оплату и отмечайте их статус.' },
  { icon: Users, title: 'Сотрудники и зарплата', text: 'Ведите список сотрудников и зарплатные ведомости с отдельными начислениями и удержаниями.' },
  { icon: Package, title: 'Запасы', text: 'Учитывайте количество товаров, цены и стоимость остатков.' },
  { icon: BarChart3, title: 'Отчёты', text: 'Смотрите сводки по вашим записям. Выгружайте таблицы в CSV и сохраняйте печатную версию в PDF.' },
  { icon: Calculator, title: 'Расчёты зарплатных налогов', text: 'Рассчитывайте стандартные случаи за 2026 год. Условия и ограничения указаны в калькуляторе; результаты требуют сверки бухгалтером.' },
];

export default function FeaturesSection() {
  return <section className="px-6 py-16 sm:py-20">
    <div className="mx-auto max-w-6xl">
      <h2 className="mb-10 text-center text-3xl font-bold">Что можно делать в Accounting app</h2>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">{features.map(({ icon: Icon, title, text }) => <article key={title} className="rounded-2xl border bg-card p-7 shadow-sm">
        <Icon className="mb-5 h-7 w-7 text-primary" /><h3 className="mb-3 text-xl font-semibold">{title}</h3><p className="leading-relaxed text-muted-foreground">{text}</p>
      </article>)}</div>
    </div>
  </section>;
}
