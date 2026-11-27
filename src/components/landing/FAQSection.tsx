import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';

const questions = [
  ['Можно попробовать без регистрации?', 'Да. Откройте демо, чтобы посмотреть разделы на примере данных. Изменения в демо не сохраняются.'],
  ['Можно пользоваться на телефоне?', 'Приложение открывается в браузере компьютера или телефона. Отдельные приложения для iOS и Android пока не выпущены.'],
  ['Можно отправить декларацию в налоговую?', 'Сейчас доступна выгрузка реестра расчётов для сверки. Официальные декларации и отправка в налоговую пока не поддерживаются.'],
  ['Подключены ли банковские счета?', 'Автоматическая загрузка данных из банков и отправка платежей пока не подключены. Денежные операции вносятся вручную.'],
  ['Какие расчёты зарплаты поддерживаются?', 'Стандартный сотрудник-резидент за полный месяц 2026 или 2027 года, юридическое лицо на общеустановленном режиме. Льготные категории, нерезиденты, неполные месяцы и другие режимы требуют отдельного расчёта.'],
  ['Нужно ли проверять результаты с бухгалтером?', 'Да. Перед использованием расчётов для выплат и отчётности их следует сверить с бухгалтером с учётом условий вашей организации.'],
];

export default function FAQSection() {
  return <section className="px-6 py-16"><div className="mx-auto max-w-3xl">
    <h2 className="mb-8 text-center text-3xl font-bold">Вопросы о приложении</h2>
    <Accordion type="single" collapsible>{questions.map(([question, answer], index) => <AccordionItem key={question} value={String(index)}><AccordionTrigger className="text-left">{question}</AccordionTrigger><AccordionContent className="leading-relaxed text-muted-foreground">{answer}</AccordionContent></AccordionItem>)}</Accordion>
  </div></section>;
}
