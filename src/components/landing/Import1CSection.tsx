import { Link } from 'react-router-dom';
import { ArrowRight, FolderInput } from 'lucide-react';

export default function Import1CSection() {
  return <section className="px-6 pb-16 sm:pb-20">
    <div className="mx-auto max-w-4xl rounded-2xl border bg-card p-8 text-center shadow-sm sm:p-10">
      <FolderInput className="mx-auto mb-5 h-8 w-8 text-primary" />
      <h2 className="mb-4 text-3xl font-bold">Лёгкий переход из 1С</h2>
      <p className="text-lg leading-relaxed text-muted-foreground">
        Перенесите учёт из 1С без ручного ввода. Достаточно выгрузить данные из «Бухгалтерии для Казахстана» 3.0, и Suzu
        перенесёт контрагентов, товары с остатками, сотрудников, остатки денег и долгов, а также продажи, расходы, банк и кассу,
        зарплатные ведомости, доверенности и счета. Работаете в версии 2.0 или другой программе 1С? Контрагентов, товары и сотрудников можно
        перенести через таблицы Excel. Перед переносом видно, что будет добавлено, а повторы не создаются.
      </p>
      <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-8">
        <Link to="/alternativa-1c" className="inline-flex items-center gap-2 font-medium text-primary hover:underline">
          Suzu как бесплатная альтернатива 1С <ArrowRight className="h-4 w-4" />
        </Link>
        <Link to="/help/import-1c" className="inline-flex items-center gap-2 font-medium text-primary hover:underline">
          Как перенести данные из 1С <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  </section>;
}
