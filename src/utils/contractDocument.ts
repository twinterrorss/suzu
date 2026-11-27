// Printable standard contract under the law of the Republic of Kazakhstan: supply, services, works,
// lease or a general contract, in Russian, Kazakh or both (two columns, Kazakh first). Parties,
// price, VAT, payment terms and requisites come from the contract and the company profile; the text
// is a common business template, not legal advice. Both languages share the clause numbering.
import { escapeHtml as e } from './exportData';
import {
  amountInWords, companyName, contractParties, isoToDots, numberInWords, plural,
  type Contract, type ContractRequisites, type ContractType, type PartyText,
} from './contracts';
import { amountInWordsKk, longDateKk, numberInWordsKk } from './kazakhText';
import { shortName } from './russianNames';

export { companyName };

type Lang = 'ru' | 'kk';
/** Case forms of a party's role: nominative, genitive, dative (Kazakh: атау, ілік, барыс септік). */
interface Role { nom: string; gen: string; dat: string }
const role = (nom: string, gen: string, dat: string): Role => ({ nom, gen, dat });
/** [provider, customer] of each contract type. */
const ROLES: Record<Lang, Record<ContractType, [Role, Role]>> = {
  ru: {
    supply: [role('Поставщик', 'Поставщика', 'Поставщику'), role('Покупатель', 'Покупателя', 'Покупателю')],
    services: [role('Исполнитель', 'Исполнителя', 'Исполнителю'), role('Заказчик', 'Заказчика', 'Заказчику')],
    works: [role('Подрядчик', 'Подрядчика', 'Подрядчику'), role('Заказчик', 'Заказчика', 'Заказчику')],
    lease: [role('Арендодатель', 'Арендодателя', 'Арендодателю'), role('Арендатор', 'Арендатора', 'Арендатору')],
    other: [role('Исполнитель', 'Исполнителя', 'Исполнителю'), role('Заказчик', 'Заказчика', 'Заказчику')],
  },
  kk: {
    supply: [role('Жеткізуші', 'Жеткізушінің', 'Жеткізушіге'), role('Сатып алушы', 'Сатып алушының', 'Сатып алушыға')],
    services: [role('Орындаушы', 'Орындаушының', 'Орындаушыға'), role('Тапсырыс беруші', 'Тапсырыс берушінің', 'Тапсырыс берушіге')],
    works: [role('Мердігер', 'Мердігердің', 'Мердігерге'), role('Тапсырыс беруші', 'Тапсырыс берушінің', 'Тапсырыс берушіге')],
    lease: [role('Жалға беруші', 'Жалға берушінің', 'Жалға берушіге'), role('Жалға алушы', 'Жалға алушының', 'Жалға алушыға')],
    other: [role('Орындаушы', 'Орындаушының', 'Орындаушыға'), role('Тапсырыс беруші', 'Тапсырыс берушінің', 'Тапсырыс берушіге')],
  },
};
export const contractRoles = (type: ContractType) => ROLES.ru[type].map(r => r.nom) as [string, string];

const TITLES: Record<Lang, Record<ContractType, string>> = {
  ru: { supply: 'ДОГОВОР ПОСТАВКИ ТОВАРОВ', services: 'ДОГОВОР ВОЗМЕЗДНОГО ОКАЗАНИЯ УСЛУГ', works: 'ДОГОВОР ПОДРЯДА', lease: 'ДОГОВОР АРЕНДЫ (ИМУЩЕСТВЕННОГО НАЙМА)', other: 'ДОГОВОР' },
  kk: { supply: 'ТАУАРЛАРДЫ ЖЕТКІЗУ ШАРТЫ', services: 'АҚЫЛЫ ҚЫЗМЕТ КӨРСЕТУ ШАРТЫ', works: 'МЕРДІГЕРЛІК ШАРТ', lease: 'МҮЛІКТІ ЖАЛҒА БЕРУ (МҮЛІКТІК ЖАЛДАУ) ШАРТЫ', other: 'ШАРТ' },
};

const MONTHS_GENITIVE = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `«${String(d).padStart(2, '0')}» ${MONTHS_GENITIVE[m - 1]} ${y} г.`;
};
const tenge = (value: number) => value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const blank = '____________';
/** Nominative, so it reads right after a dash: «10 (десять) календарных дней». */
const calendarDays = (n: number) => `${n} (${numberInWords(n)}) ${plural(n, 'календарный день', 'календарных дня', 'календарных дней')}`;
const calendarDaysKk = (n: number) => `${n} (${numberInWordsKk(n)}) күнтізбелік күн`;
/** Lower-case the first letter inside a sentence, unless it starts an abbreviation (ТОО, IT). */
const inSentence = (text: string) => /^[А-ЯЁӘҒҚҢӨҰҮҺІA-Z][а-яёәғқңөұүһіa-z]/.test(text) ? text[0].toLocaleLowerCase('ru') + text.slice(1) : text;
const multiline = (text: string) => e(text).replace(/\n/g, '<br>');

type Paragraph = [string, string];
interface Section { title: string; paragraphs: Paragraph[] }
interface Doc { title: string; city: string; date: string; preamble: string; sections: Section[] }
type Party = PartyText & { role: Role };

interface Ctx {
  c: Contract;
  company: ContractRequisites;
  P: Role; C: Role;
  first: Party; second: Party;
  weProvide: boolean;
  bilingual: boolean;
}

function context(c: Contract, company: ContractRequisites, lang: Lang): Ctx {
  const [P, C] = ROLES[lang][c.type];
  const parties = contractParties(c, company);
  const weProvide = c.direction === 'sale';
  const ours: Party = { ...parties.company, role: weProvide ? P : C };
  const theirs: Party = { ...parties.counterparty, role: weProvide ? C : P };
  const [first, second] = weProvide ? [ours, theirs] : [theirs, ours];
  return { c, company, P, C, first, second, weProvide, bilingual: c.language === 'both' };
}

// ——— Russian ———

function preambleRu(p: Party, side: string) {
  const name = `<b>${e(p.name || blank)}</b>`;
  const called = `в дальнейшем «${e(p.role.nom)}»`;
  if (p.kind === 'individual') return `${name}, именуемый(-ая) ${called}, ${side}`;
  if (p.kind === 'ip') return `${name}, именуемый(-ая) ${called}, действующий(-ая) на основании ${e(p.basis || blank)}, ${side}`;
  return `${name}, именуемое ${called}, в лице ${e(p.representative || blank)}, действующего(-ей) на основании ${e(p.basis || blank)}, ${side}`;
}

function russian(x: Ctx): Doc {
  const { c, P, C } = x;
  const subject = e(inSentence(c.subject));
  const doc = { supply: 'накладной на отпуск запасов на сторону', services: 'акта выполненных работ (оказанных услуг)', works: 'акта выполненных работ (оказанных услуг)', lease: 'счёта на оплату', other: 'документа, подтверждающего исполнение обязательств' }[c.type];
  const period = `с ${isoToDots(c.startDate)} ${c.endDate ? 'по ' + isoToDots(c.endDate) : 'до полного исполнения обязательств'}`;
  const vat = c.vatRate === 'none' ? (x.weProvide && !x.company.vat_payer ? `без НДС (${P.nom} не является плательщиком НДС)` : 'без НДС')
    : c.vatRate === '0' ? 'НДС по ставке 0%' : `в том числе НДС ${c.vatRate}% — ${tenge(c.vatAmount)} тенге`;

  const subjectText: Record<ContractType, string> = {
    supply: `${P.nom} обязуется передать в собственность ${C.gen}, а ${C.nom} — принять и оплатить товары: ${subject}. Наименование, количество, ассортимент и цена товаров указываются в спецификациях, счетах на оплату и накладных, которые являются неотъемлемой частью Договора.`,
    services: `${P.nom} обязуется по заданию ${C.gen} оказать услуги: ${subject}, а ${C.nom} обязуется оплатить эти услуги.`,
    works: `${P.nom} обязуется по заданию ${C.gen} выполнить работы: ${subject} и сдать их результат ${C.dat}, а ${C.nom} обязуется принять результат работ и оплатить его.`,
    lease: `${P.nom} обязуется предоставить ${C.dat} за плату во временное владение и пользование имущество: ${subject}.`,
    other: `Предмет Договора: ${subject}.`,
  };
  const price: Paragraph[] = [];
  if (c.amount > 0) {
    const what = c.type === 'lease' ? 'Общая сумма арендной платы за срок действия Договора' : 'Общая сумма Договора';
    price.push(['2.1', `${what} составляет ${tenge(c.amount)} тенге (${e(amountInWords(c.amount))}), ${vat}.`]);
  } else {
    price.push(['2.1', `Сумма Договора определяется суммой счетов на оплату и ${doc}, подписанных Сторонами за срок действия Договора; цены указываются ${vat}.`]);
  }
  if (c.type === 'lease') price.push(['2.2', `Арендная плата вносится ежемесячно на основании счёта на оплату. Срок внесения — ${calendarDays(c.paymentDays)} после окончания месяца аренды.`]);
  else if (c.prepaymentPercent === 100) price.push(['2.2', `${C.nom} вносит 100% предоплату в течение 5 (пяти) банковских дней с даты выставления счёта на оплату.`]);
  else if (c.prepaymentPercent > 0) price.push(['2.2', `${C.nom} вносит предоплату в размере ${c.prepaymentPercent}% в течение 5 (пяти) банковских дней с даты выставления счёта на оплату. Срок оплаты оставшейся части — ${calendarDays(c.paymentDays)} с даты подписания ${doc}.`]);
  else price.push(['2.2', `Срок оплаты ${{ supply: 'товаров', works: 'работ', services: 'услуг', other: 'по Договору', lease: '' }[c.type]} — ${calendarDays(c.paymentDays)} с даты подписания ${doc}.`]);
  price.push(['2.3', `Оплата производится в безналичном порядке на банковский счёт ${P.gen}, указанный в разделе 10 Договора. Датой оплаты считается дата зачисления денег на счёт ${P.gen}.`]);
  price.push(['2.4', `${P.nom} выписывает электронные счета-фактуры в информационной системе электронных счетов-фактур в случаях и в сроки, установленные налоговым законодательством Республики Казахстан.`]);

  const execution: Record<ContractType, Paragraph[]> = {
    supply: [
      ['3.1', `Поставка осуществляется в сроки, согласованные Сторонами в спецификации или заявке ${C.gen}, в пределах срока действия Договора. Доставка осуществляется силами и за счёт ${P.gen}, если иное не согласовано Сторонами.`],
      ['3.2', `Передача товаров оформляется накладной на отпуск запасов на сторону. Право собственности и риск случайной гибели товаров переходят к ${C.dat} с момента подписания накладной.`],
      ['3.3', `${C.nom} проверяет количество и качество товаров при приёмке. Претензии по скрытым недостаткам предъявляются в течение 10 (десяти) календарных дней с момента их обнаружения.`],
    ],
    services: [
      ['3.1', `Услуги оказываются ${period}.`],
      ['3.2', `По завершении оказания услуг (этапа услуг) ${P.nom} представляет ${C.dat} акт выполненных работ (оказанных услуг).`],
      ['3.3', `${C.nom} в течение 5 (пяти) рабочих дней подписывает акт или направляет мотивированный отказ. При отсутствии мотивированного отказа в этот срок услуги считаются принятыми.`],
    ],
    works: [
      ['3.1', `Работы выполняются ${period}.`],
      ['3.2', `По завершении работ (этапа работ) ${P.nom} представляет ${C.dat} акт выполненных работ (оказанных услуг). ${P.nom} выполняет работы своими материалами и средствами, если иное не согласовано Сторонами.`],
      ['3.3', `${C.nom} в течение 5 (пяти) рабочих дней принимает результат работ и подписывает акт или направляет мотивированный отказ. Недостатки, выявленные при приёмке, ${P.nom} устраняет за свой счёт в согласованный Сторонами срок.`],
    ],
    lease: [
      ['3.1', `Имущество передаётся ${C.dat} по акту приёма-передачи не позднее 3 (трёх) рабочих дней с ${isoToDots(c.startDate)}.`],
      ['3.2', `${C.nom} использует имущество по назначению, поддерживает его в исправном состоянии, производит текущий ремонт за свой счёт и не передаёт имущество в субаренду без письменного согласия ${P.gen}. Капитальный ремонт производит ${P.nom}.`],
      ['3.3', `По окончании срока аренды ${C.nom} возвращает имущество по акту приёма-передачи в том состоянии, в котором его получил, с учётом нормального износа.`],
    ],
    other: [
      ['3.1', `Обязательства исполняются ${period}.`],
      ['3.2', 'Исполнение обязательств подтверждается первичными документами, подписанными Сторонами.'],
    ],
  };
  const other: Paragraph[] = [
    ['9.1', 'Изменения и дополнения к Договору действительны, если они совершены в письменной форме и подписаны обеими Сторонами, в том числе электронной цифровой подписью.'],
    ['9.2', `Договор составлен ${x.bilingual ? 'на государственном и русском языках' : 'на русском языке'} в двух экземплярах, имеющих одинаковую юридическую силу, по одному для каждой из Сторон.`],
    ['9.3', 'Во всём, что не предусмотрено Договором, Стороны руководствуются законодательством Республики Казахстан.'],
  ];
  if (c.notes) other.push(['9.4', 'Особые условия: ' + multiline(c.notes)]);

  return {
    title: `${TITLES.ru[c.type]} № ${e(c.number)}`, city: `г. ${e(c.city || blank)}`, date: longDate(c.date),
    preamble: `${preambleRu(x.first, 'с одной стороны')}, и ${preambleRu(x.second, 'с другой стороны')}, вместе именуемые «Стороны», заключили настоящий Договор о нижеследующем:`,
    sections: [
      { title: 'Предмет договора', paragraphs: [['1.1', subjectText[c.type]]] },
      { title: 'Цена договора и порядок расчётов', paragraphs: price },
      { title: 'Порядок исполнения', paragraphs: execution[c.type] },
      { title: 'Права и обязанности сторон', paragraphs: [
        ['4.1', 'Стороны обязуются надлежащим образом и в установленные сроки исполнять обязательства по Договору.'],
        ['4.2', 'Сторона письменно уведомляет другую Сторону об изменении своих наименования, адреса и банковских реквизитов в течение 5 (пяти) рабочих дней с даты изменения.'],
        ['4.3', 'По запросу любой из Сторон Стороны проводят сверку взаиморасчётов с подписанием акта сверки.'],
      ] },
      { title: 'Ответственность сторон', paragraphs: [
        ['5.1', `За нарушение срока оплаты ${C.nom} уплачивает ${P.dat} пеню в размере 0,1% от неоплаченной суммы за каждый день просрочки, но не более 10% от неоплаченной суммы.`],
        ['5.2', `За нарушение срока исполнения обязательств ${P.nom} уплачивает ${C.dat} пеню в размере 0,1% от стоимости неисполненных обязательств за каждый день просрочки, но не более 10% от этой стоимости.`],
        ['5.3', 'Уплата неустойки не освобождает Стороны от исполнения обязательств по Договору.'],
      ] },
      { title: 'Обстоятельства непреодолимой силы', paragraphs: [
        ['6.1', 'Стороны освобождаются от ответственности за неисполнение обязательств, если оно вызвано обстоятельствами непреодолимой силы (стихийные бедствия, военные действия, акты государственных органов и другие чрезвычайные и непредотвратимые обстоятельства).'],
        ['6.2', 'Сторона, для которой создалась невозможность исполнения, письменно уведомляет другую Сторону о наступлении и прекращении таких обстоятельств в течение 5 (пяти) рабочих дней.'],
        ['6.3', 'Если такие обстоятельства длятся более 2 (двух) месяцев, каждая из Сторон вправе отказаться от Договора с проведением взаиморасчётов за исполненное.'],
      ] },
      { title: 'Разрешение споров', paragraphs: [
        ['7.1', 'Споры разрешаются путём переговоров. Сторона, получившая претензию, отвечает на неё в течение 10 (десяти) календарных дней.'],
        ['7.2', 'При недостижении согласия спор рассматривается в суде в порядке, установленном законодательством Республики Казахстан.'],
      ] },
      { title: 'Срок действия договора', paragraphs: [
        ['8.1', `Договор вступает в силу ${c.startDate === c.date ? 'с даты подписания' : 'с ' + isoToDots(c.startDate)} и действует ${c.endDate ? `по ${isoToDots(c.endDate)}` : 'до полного исполнения Сторонами обязательств'}, а в части расчётов — до полного исполнения Сторонами обязательств.`],
        ['8.2', 'Договор может быть расторгнут по соглашению Сторон, а также в одностороннем порядке в случаях, предусмотренных законодательством Республики Казахстан, с письменным уведомлением другой Стороны не менее чем за 30 (тридцать) календарных дней.'],
      ] },
      { title: 'Прочие условия', paragraphs: other },
      { title: 'Реквизиты и подписи сторон', paragraphs: [] },
    ],
  };
}

// ——— Kazakh ———

function preambleKk(p: Party, side: string) {
  const name = `<b>${e(p.nameKk || blank)}</b>`;
  const called = `бұдан әрі «${e(p.role.nom)}» деп аталатын`;
  if (p.kind === 'individual') return `${called} ${name}, ${side}`;
  if (p.kind === 'ip') return `${called}, ${e(p.basisKk || blank)} негізінде әрекет ететін ${name}, ${side}`;
  return `${called}, ${e(p.basisKk || blank)} негізінде әрекет ететін ${e(p.positionKk || blank)} ${e(p.signer || blank)} атынан ${name}, ${side}`;
}

function kazakh(x: Ctx): Doc {
  const { c, P, C } = x;
  const subject = e(inSentence(c.subjectKk));
  const docDat = { supply: 'жүкқұжатқа', services: 'орындалған жұмыстар (көрсетілген қызметтер) актісіне', works: 'орындалған жұмыстар (көрсетілген қызметтер) актісіне', lease: 'төлем шотына', other: 'міндеттемелердің орындалуын растайтын құжатқа' }[c.type];
  const docsGen = { supply: 'жүкқұжаттардың', services: 'актілердің', works: 'актілердің', lease: 'шоттардың', other: 'құжаттардың' }[c.type];
  const period = `${isoToDots(c.startDate)} ж. бастап ${c.endDate ? isoToDots(c.endDate) + ' ж. дейін' : 'міндеттемелер толық орындалғанға дейін'}`;
  const vat = c.vatRate === 'none' ? (x.weProvide && !x.company.vat_payer ? `ҚҚС-сыз (${P.nom} ҚҚС төлеушісі болып табылмайды)` : 'ҚҚС-сыз')
    : c.vatRate === '0' ? 'ҚҚС 0% мөлшерлемесі бойынша' : `оның ішінде ҚҚС ${c.vatRate}% — ${tenge(c.vatAmount)} теңге`;

  const subjectText: Record<ContractType, string> = {
    supply: `${P.nom} ${C.gen} меншігіне мына тауарларды беруге міндеттенеді: ${subject}, ал ${C.nom} оларды қабылдауға және төлеуге міндеттенеді. Тауарлардың атауы, саны, ассортименті және бағасы Шарттың ажырамас бөлігі болып табылатын спецификацияларда, төлем шоттарында және жүкқұжаттарда көрсетіледі.`,
    services: `${P.nom} ${C.gen} тапсырмасы бойынша мына қызметтерді көрсетуге міндеттенеді: ${subject}, ал ${C.nom} осы қызметтерге ақы төлеуге міндеттенеді.`,
    works: `${P.nom} ${C.gen} тапсырмасы бойынша мына жұмыстарды орындауға және олардың нәтижесін ${C.dat} тапсыруға міндеттенеді: ${subject}, ал ${C.nom} жұмыс нәтижесін қабылдауға және оған ақы төлеуге міндеттенеді.`,
    lease: `${P.nom} ${C.dat} ақыға уақытша иеленуге және пайдалануға мына мүлікті беруге міндеттенеді: ${subject}.`,
    other: `Шарттың мәні: ${subject}.`,
  };
  const price: Paragraph[] = [];
  if (c.amount > 0) {
    const what = c.type === 'lease' ? 'Шарттың қолданылу мерзіміндегі жалдау ақысының жалпы сомасы' : 'Шарттың жалпы сомасы';
    price.push(['2.1', `${what} ${tenge(c.amount)} теңгені (${e(amountInWordsKk(c.amount))}) құрайды, ${vat}.`]);
  } else {
    price.push(['2.1', `Шарттың сомасы Шарттың қолданылу мерзімі ішінде Тараптар қол қойған төлем шоттарының және ${docsGen} сомасымен айқындалады; бағалар ${vat} көрсетіледі.`]);
  }
  if (c.type === 'lease') price.push(['2.2', `Жалдау ақысы төлем шоты негізінде ай сайын енгізіледі. Енгізу мерзімі — жалдау айы аяқталғаннан кейін ${calendarDaysKk(c.paymentDays)}.`]);
  else if (c.prepaymentPercent === 100) price.push(['2.2', `${C.nom} төлем шоты ұсынылған күннен бастап 5 (бес) банктік күн ішінде 100% алдын ала төлем жасайды.`]);
  else if (c.prepaymentPercent > 0) price.push(['2.2', `${C.nom} төлем шоты ұсынылған күннен бастап 5 (бес) банктік күн ішінде ${c.prepaymentPercent}% мөлшерінде алдын ала төлем жасайды. Қалған бөлігін төлеу мерзімі — ${docDat} қол қойылған күннен бастап ${calendarDaysKk(c.paymentDays)}.`]);
  else price.push(['2.2', `${{ supply: 'Тауарларды төлеу', works: 'Жұмыстарды төлеу', services: 'Қызметтерді төлеу', other: 'Шарт бойынша төлеу', lease: '' }[c.type]} мерзімі — ${docDat} қол қойылған күннен бастап ${calendarDaysKk(c.paymentDays)}.`]);
  price.push(['2.3', `Төлем Шарттың 10-бөлімінде көрсетілген ${P.gen} банктік шотына қолма-қол ақшасыз тәртіппен жүргізіледі. Ақшаның ${P.gen} шотына түскен күні төлем күні болып есептеледі.`]);
  price.push(['2.4', `${P.nom} Қазақстан Республикасының салық заңнамасында белгіленген жағдайларда және мерзімдерде электрондық шот-фактуралар ақпараттық жүйесінде электрондық шот-фактуралар жазып береді.`]);

  const execution: Record<ContractType, Paragraph[]> = {
    supply: [
      ['3.1', `Жеткізу Тараптар спецификацияда немесе ${C.gen} өтінімінде келіскен мерзімдерде, Шарттың қолданылу мерзімі шегінде жүзеге асырылады. Егер Тараптар өзгеше келіспесе, жеткізу ${P.gen} күшімен және есебінен жүзеге асырылады.`],
      ['3.2', `Тауарларды беру қорларды жағына босатуға арналған жүкқұжатпен ресімделеді. Тауарларға меншік құқығы және кездейсоқ жою тәуекелі жүкқұжатқа қол қойылған сәттен бастап ${C.dat} ауысады.`],
      ['3.3', `${C.nom} қабылдау кезінде тауарлардың саны мен сапасын тексереді. Жасырын кемшіліктер бойынша наразылықтар олар анықталған сәттен бастап 10 (он) күнтізбелік күн ішінде қойылады.`],
    ],
    services: [
      ['3.1', `Қызметтер ${period} көрсетіледі.`],
      ['3.2', `Қызметтерді (қызметтер кезеңін) көрсету аяқталғаннан кейін ${P.nom} ${C.dat} орындалған жұмыстар (көрсетілген қызметтер) актісін ұсынады.`],
      ['3.3', `${C.nom} 5 (бес) жұмыс күні ішінде актіге қол қояды немесе дәлелді бас тартуды жібереді. Осы мерзімде дәлелді бас тарту болмаған жағдайда қызметтер қабылданған болып есептеледі.`],
    ],
    works: [
      ['3.1', `Жұмыстар ${period} орындалады.`],
      ['3.2', `Жұмыстар (жұмыстар кезеңі) аяқталғаннан кейін ${P.nom} ${C.dat} орындалған жұмыстар (көрсетілген қызметтер) актісін ұсынады. Егер Тараптар өзгеше келіспесе, ${P.nom} жұмыстарды өз материалдарымен және құралдарымен орындайды.`],
      ['3.3', `${C.nom} 5 (бес) жұмыс күні ішінде жұмыстардың нәтижесін қабылдап, актіге қол қояды немесе дәлелді бас тартуды жібереді. Қабылдау кезінде анықталған кемшіліктерді ${P.nom} Тараптар келіскен мерзімде өз есебінен жояды.`],
    ],
    lease: [
      ['3.1', `Мүлік ${isoToDots(c.startDate)} ж. бастап 3 (үш) жұмыс күнінен кешіктірілмей қабылдау-беру актісі бойынша ${C.dat} беріледі.`],
      ['3.2', `${C.nom} мүлікті мақсаты бойынша пайдаланады, оны жарамды күйде ұстайды, өз есебінен ағымдағы жөндеу жүргізеді және ${P.gen} жазбаша келісімінсіз мүлікті қосалқы жалға бермейді. Күрделі жөндеуді ${P.nom} жүргізеді.`],
      ['3.3', `Жалдау мерзімі аяқталғаннан кейін ${C.nom} мүлікті қалыпты тозуын ескере отырып, қандай күйде алса, сондай күйде қабылдау-беру актісі бойынша қайтарады.`],
    ],
    other: [
      ['3.1', `Міндеттемелер ${period} орындалады.`],
      ['3.2', 'Міндеттемелердің орындалуы Тараптар қол қойған бастапқы құжаттармен расталады.'],
    ],
  };
  const other: Paragraph[] = [
    ['9.1', 'Шартқа өзгерістер мен толықтырулар, егер олар жазбаша нысанда жасалса және екі Тарап қол қойса, оның ішінде электрондық цифрлық қолтаңбамен қол қойса, жарамды болады.'],
    ['9.2', `Шарт ${x.bilingual ? 'мемлекеттік және орыс тілдерінде' : 'мемлекеттік тілде'} бірдей заңды күші бар екі данада, Тараптардың әрқайсысы үшін бір данадан жасалды.`],
    ['9.3', 'Шартта көзделмеген барлық жағдайларда Тараптар Қазақстан Республикасының заңнамасын басшылыққа алады.'],
  ];
  if (c.notes) other.push(['9.4', 'Ерекше талаптар: ' + multiline(c.notesKk)]);

  return {
    title: `${TITLES.kk[c.type]} № ${e(c.number)}`, city: `${e(c.city || blank)} қ.`, date: longDateKk(c.date),
    preamble: `${preambleKk(x.first, 'бір тараптан')}, және ${preambleKk(x.second, 'екінші тараптан')}, бірлесіп «Тараптар» деп аталатындар, төмендегілер туралы осы Шартты жасасты:`,
    sections: [
      { title: 'Шарттың мәні', paragraphs: [['1.1', subjectText[c.type]]] },
      { title: 'Шарттың бағасы және есеп айырысу тәртібі', paragraphs: price },
      { title: 'Орындау тәртібі', paragraphs: execution[c.type] },
      { title: 'Тараптардың құқықтары мен міндеттері', paragraphs: [
        ['4.1', 'Тараптар Шарт бойынша міндеттемелерді тиісінше және белгіленген мерзімдерде орындауға міндеттенеді.'],
        ['4.2', 'Тарап өзінің атауы, мекенжайы және банктік деректемелері өзгергені туралы басқа Тарапқа өзгерген күннен бастап 5 (бес) жұмыс күні ішінде жазбаша хабарлайды.'],
        ['4.3', 'Тараптардың кез келгенінің сұрауы бойынша Тараптар салыстыру актісіне қол қоя отырып, өзара есеп айырысуларды салыстыруды жүргізеді.'],
      ] },
      { title: 'Тараптардың жауапкершілігі', paragraphs: [
        ['5.1', `Төлем мерзімін бұзғаны үшін ${C.nom} ${P.dat} мерзімі өткен әрбір күн үшін төленбеген соманың 0,1% мөлшерінде, бірақ төленбеген соманың 10%-ынан аспайтын өсімпұл төлейді.`],
        ['5.2', `Міндеттемелерді орындау мерзімін бұзғаны үшін ${P.nom} ${C.dat} мерзімі өткен әрбір күн үшін орындалмаған міндеттемелер құнының 0,1% мөлшерінде, бірақ осы құнның 10%-ынан аспайтын өсімпұл төлейді.`],
        ['5.3', 'Тұрақсыздық айыбын төлеу Тараптарды Шарт бойынша міндеттемелерді орындаудан босатпайды.'],
      ] },
      { title: 'Еңсерілмейтін күш мән-жайлары', paragraphs: [
        ['6.1', 'Егер міндеттемелердің орындалмауы еңсерілмейтін күш мән-жайларынан (дүлей зілзалалар, әскери іс-қимылдар, мемлекеттік органдардың актілері және басқа да төтенше және алдын алуға болмайтын мән-жайлар) туындаса, Тараптар міндеттемелерді орындамағаны үшін жауапкершіліктен босатылады.'],
        ['6.2', 'Орындау мүмкін болмай қалған Тарап басқа Тарапқа мұндай мән-жайлардың басталғаны және тоқтатылғаны туралы 5 (бес) жұмыс күні ішінде жазбаша хабарлайды.'],
        ['6.3', 'Егер мұндай мән-жайлар 2 (екі) айдан астам уақытқа созылса, Тараптардың әрқайсысы орындалғаны үшін өзара есеп айырысу жүргізе отырып, Шарттан бас тартуға құқылы.'],
      ] },
      { title: 'Дауларды шешу', paragraphs: [
        ['7.1', 'Даулар келіссөздер жолымен шешіледі. Наразылықты алған Тарап оған 10 (он) күнтізбелік күн ішінде жауап береді.'],
        ['7.2', 'Келісімге қол жеткізілмеген жағдайда дау Қазақстан Республикасының заңнамасында белгіленген тәртіппен сотта қаралады.'],
      ] },
      { title: 'Шарттың қолданылу мерзімі', paragraphs: [
        ['8.1', `Шарт ${c.startDate === c.date ? 'қол қойылған күннен бастап' : isoToDots(c.startDate) + ' ж. бастап'} күшіне енеді және ${c.endDate ? isoToDots(c.endDate) + ' ж. дейін, ал есеп айырысу бөлігінде — Тараптар міндеттемелерді толық орындағанға дейін' : 'Тараптар міндеттемелерді толық орындағанға дейін'} қолданылады.`],
        ['8.2', 'Шарт Тараптардың келісімі бойынша, сондай-ақ Қазақстан Республикасының заңнамасында көзделген жағдайларда басқа Тарапты кемінде 30 (отыз) күнтізбелік күн бұрын жазбаша хабардар ете отырып, біржақты тәртіппен бұзылуы мүмкін.'],
      ] },
      { title: 'Өзге де талаптар', paragraphs: other },
      { title: 'Тараптардың деректемелері және қолдары', paragraphs: [] },
    ],
  };
}

// ——— Layout ———

const LABELS: Record<Lang, Record<'bin' | 'iin' | 'address' | 'bank' | 'bik' | 'iik', string>> = {
  ru: { bin: 'БИН', iin: 'ИИН', address: 'Адрес', bank: 'Банк', bik: 'БИК', iik: 'ИИК' },
  kk: { bin: 'БСН', iin: 'ЖСН', address: 'Мекенжайы', bank: 'Банк', bik: 'БСК', iik: 'ЖСК' },
};

function requisites(c: Contract, company: ContractRequisites, langs: Lang[]): string {
  const label = (key: keyof typeof LABELS.ru) => [...new Set(langs.map(l => LABELS[l][key]))].join(' / ');
  const parties = contractParties(c, company);
  const weProvide = c.direction === 'sale';
  const block = (party: PartyText, provider: boolean, lines: [string, string | null | undefined][]) => {
    const roles = langs.map(l => ROLES[l][c.type][provider ? 0 : 1].nom).join(' / ');
    const names = [...new Set(langs.map(l => (l === 'kk' ? party.nameKk : party.name) || blank))];
    return `<td>
<p><b>${e(roles)}</b></p>${names.map(n => `<p><b>${e(n)}</b></p>`).join('')}
${lines.filter(([, v]) => v).map(([k, v]) => `<p>${e(k)}: ${e(v)}</p>`).join('')}
<p class="sign">${blank} / ${e(party.signer ? shortName(party.signer) : blank)} /</p></td>`;
  };
  const ours = block(parties.company, weProvide, [
    [company.entity_type === 'ip' ? label('iin') : label('bin'), company.bin_iin], [label('address'), company.legal_address],
    [label('bank'), company.bank_name], [label('bik'), company.bik], [label('iik'), company.iban],
  ]);
  const theirs = block(parties.counterparty, !weProvide, [
    [c.counterpartyKind === 'legal' ? label('bin') : label('iin'), c.counterpartyBinIin], [label('address'), c.counterpartyAddress],
    [label('bank'), c.counterpartyBank], [label('bik'), c.counterpartyBik], [label('iik'), c.counterpartyIban],
  ]);
  return `<table class="req"><tbody><tr>${weProvide ? ours + theirs : theirs + ours}</tr></tbody></table>`;
}

const STYLE = `<style>body{font:12px/1.45 "Times New Roman",serif}h1{font-size:15px;text-align:center;margin:0 0 4px}
h2{background:none;color:#000;text-align:center;font-size:13px;padding:0;margin:14px 0 6px}
p{margin:0 0 6px;text-align:justify}.n{font-weight:bold}.head{display:flex;justify-content:space-between;gap:8px;margin:12px 0}
table.req td,table.bi td{border:none;vertical-align:top;width:50%;padding:0 12px 0 0}table.req p{text-align:left;margin:0 0 3px}.sign{margin-top:28px!important}
table.bi td{padding:0 8px}table.bi td+td{border-left:1px solid #999}table.bi h1{font-size:13px}table.bi h2{font-size:12px}</style>`;

const paragraph = ([n, text]: Paragraph) => `<p><span class="n">${n}.</span> ${text}</p>`;
const heading = (title: string, i: number) => `<h2>${i + 1}. ${e(title).toUpperCase()}</h2>`;

/** HTML body of the contract, ready for printHtml (A4 portrait). */
export function contractHtml(c: Contract, company: ContractRequisites): string {
  const langs: Lang[] = c.language === 'both' ? ['kk', 'ru'] : [c.language];
  const docs = langs.map(lang => (lang === 'kk' ? kazakh : russian)(context(c, company, lang)));
  const req = requisites(c, company, langs);
  if (docs.length === 1) {
    const [doc] = docs;
    return `${STYLE}<h1>${doc.title}</h1>
<div class="head"><span>${doc.city}</span><span>${doc.date}</span></div>
<p>${doc.preamble}</p>
${doc.sections.map((section, i) => heading(section.title, i) + section.paragraphs.map(paragraph).join('')).join('')}
${req}`;
  }
  // Two columns, Kazakh first; each clause sits next to its translation (both texts share the numbering).
  const row = (cells: string[]) => `<tr>${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`;
  const rows = [
    row(docs.map(d => `<h1>${d.title}</h1><div class="head"><span>${d.city}</span><span>${d.date}</span></div>`)),
    row(docs.map(d => `<p>${d.preamble}</p>`)),
  ];
  docs[0].sections.forEach((section, i) => {
    rows.push(row(docs.map(d => heading(d.sections[i].title, i))));
    section.paragraphs.forEach((_, j) => rows.push(row(docs.map(d => paragraph(d.sections[i].paragraphs[j])))));
  });
  return `${STYLE}<table class="bi"><tbody>${rows.join('')}</tbody></table>${req}`;
}
