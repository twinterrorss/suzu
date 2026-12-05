// Transfer from a 1C «Бухгалтерия для Казахстана» 3.0 archive (data_dump.zip), on the made-up archive
// of tests/dump-archive.cjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('./load.cjs');
const { zip } = require('./zip-writer.cjs');
const XML = require('../src/utils/import1c/xml.ts');
const D = require('../src/utils/import1c/dump.ts');
const P = require('../src/utils/import1c/dumpPlan.ts');

const { recalculatePayrolls } = require('../src/utils/payroll.ts');
const { calculateKazakhstanTaxes } = require('../src/utils/kazakhstanTaxCalculations.ts');

const {
  archive, PERSON, LLP, BRANCH, IP, BUYER, SUPPLIER, FOREIGN, GOODS, FLOUR, SERVICE, SALE_CONTRACT, PURCHASE_CONTRACT, WITHOUT, OTHER, SALE1, SALE2, PURCHASE, EMP, EMP2, EMP3,
  PAY_IN, CASH_OUT, CARD, PAY_USD, ATTORNEY, INVOICE, ADVANCE, EXTRA_COSTS, ACT, FX_PURCHASE, SALE_RETURN, PURCHASE_RETURN, RAW_RETURN, CUSTOMS, EAEU,
} = require('./dump-archive.cjs');

const NOTHING = { clientBins: new Set(), inventory: [], employees: [], contracts: [], sales: [], expenses: [] };
const OPTIONS = { organization: LLP, start: '2017-01-01', company: { vat_payer: true, entity_type: 'too', director_name: 'Директор Д. Д.' }, today: new Date('2026-12-05T10:00:00Z') };
const ids = () => { let n = 0; return () => `id-${++n}`; };

test('1C dump XML: elements at a depth, entities, xsi:type and nil, chunk boundaries', async () => {
  const xml = '﻿<?xml version="1.0"?><!-- c --><Data><E><cc:Obj><cc:A xsi:type="cc:CatalogRef.X">a &amp; &lt;b&gt; &#1078;</cc:A><cc:B xsi:nil="true"/><cc:T><cc:C>1</cc:C></cc:T><cc:T><cc:C>2</cc:C></cc:T><cc:D><![CDATA[<raw>]]></cc:D></cc:Obj></E><E><cc:Obj><cc:A>второй</cc:A></cc:Obj></E></Data>';
  const bytes = new TextEncoder().encode(xml);
  // One byte at a time: tags, entities and Cyrillic letters are split between chunks.
  const stream = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(new Uint8Array([b])); c.close(); } });
  const nodes = [];
  for await (const node of XML.xmlElements(stream, 3)) nodes.push(node);
  assert.equal(nodes.length, 2);
  assert.equal(XML.field(nodes[0], 'A'), 'a & <b> ж');
  assert.equal(XML.child(nodes[0], 'A').type, 'CatalogRef.X');
  assert.equal(XML.child(nodes[0], 'B').nil, true);
  assert.deepEqual(XML.all(nodes[0], 'T').map(t => XML.field(t, 'C')), ['1', '2']);
  assert.equal(XML.field(nodes[0], 'D'), '<raw>');
  assert.equal(XML.field(nodes[1], 'A'), 'второй');
  const broken = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('<Data><E><cc:Obj><cc:A>1</cc:A>')); c.close(); } });
  await assert.rejects(async () => { for await (const _ of XML.xmlElements(broken, 3)) void _; }, /оборван/);
});

test('1C dump: catalogs, documents and register balances are read from the archive', async () => {
  const stages = [];
  const data = await D.readDump(archive(), (done, total, stage) => stages.push(stage));
  assert.equal(data.version, '3.0.75.1');
  assert.equal(stages.at(-1), 'Готово');
  assert.deepEqual(data.organizations.map(o => [o.name, o.head === LLP]), [['Ромашка', true], ['Ромашка-Юг (филиал)', true], ['ИП Петров', false]]);
  assert.deepEqual(P.headOrganizations(data).map(o => o.name), ['Ромашка', 'ИП Петров']);
  assert.deepEqual([...P.organizationGroup(data, LLP)].sort(), [LLP, BRANCH].sort());
  assert.equal(data.counterparties.size, 4, 'folders and deleted counterparties are left out');
  assert.deepEqual([data.countries.get(data.counterparties.get(FOREIGN).country), data.counterparties.get(FOREIGN).foreignTaxId], [{ code: 'RU', name: 'Российская Федерация' }, '7701234567']);
  assert.deepEqual(data.contacts.get(BUYER), { phones: ['+7 701 111 2233'], emails: ['mir@example.kz'], addresses: ['Алматы, Абая 1'] });
  assert.equal(data.contacts.size, 1);
  assert.equal(data.items.get(GOODS).group, 'Выпечка');
  assert.equal(data.items.get(FLOUR).name, 'Мука пшеничная');
  assert.deepEqual(data.employees.map(e => e.name), ['Абаев Булат Омарович', 'Абаев Булат Омарович', 'Иванова Анна Петровна']);
  assert.equal(data.salaries.get(EMP), 85000, 'the largest accrual of the latest date');
  assert.equal(data.documents.length, 12, 'unposted documents are left out');
  const saleReturn = data.documents.find(d => d.ref === SALE_RETURN);
  assert.deepEqual([saleReturn.kind, saleReturn.isReturn, saleReturn.basis, saleReturn.amount], ['sale', true, SALE1, 116]);
  assert.deepEqual([data.documents.find(d => d.ref === PURCHASE_RETURN).kind, data.documents.find(d => d.ref === SALE1).isReturn], ['purchase', false]);
  const fx = data.documents.find(d => d.ref === FX_PURCHASE);
  assert.deepEqual([fx.foreign, fx.currency, fx.amount, fx.tenge], [true, 'USD', 100, 47000], 'a currency document gets its tenge total from the register');
  assert.equal(data.documents.find(d => d.ref === SALE1).tenge, 0);
  // The distribution table of additional costs is not a list of purchases; supplier payments from an advance are not expenses.
  assert.deepEqual(data.documents.find(d => d.ref === EXTRA_COSTS).lines.map(l => [l.text, l.amount]), [['Доставка муки', 800]]);
  assert.deepEqual([data.documents.find(d => d.ref === ADVANCE).amount, data.documents.find(d => d.ref === ADVANCE).person], [1500, 'Абаев Булат Омарович']);
  assert.deepEqual(data.payments.map(p => [p.ref, p.channel, p.direction, p.amount, p.foreign]).sort(), [
    [CARD, 'card', 'in', 700, false], [CASH_OUT, 'cash', 'out', 2000, false], [PAY_IN, 'bank', 'in', 1160, false], [PAY_USD, 'bank', 'out', 100, true],
  ].sort());
  assert.equal(data.payments.find(p => p.ref === CASH_OUT).party, 'Абаев Булат Омарович');
  assert.deepEqual(data.payments.find(p => p.ref === PAY_IN).invoices, [INVOICE]);
  // Money on the cash and bank accounts, in tenge from the register.
  const group = P.organizationGroup(data, LLP);
  assert.deepEqual([D.moneyAt(data, group, 'cash'), D.moneyAt(data, group, 'bank'), D.moneyAt(data, group, 'bank', '2017-01-01'), D.moneyAt(data, group, 'cash', '2017-02-11')], [3000, 54660, 100000, 3000]);
  // Settlements by counterparty, contract and document, by day.
  const debts = [...data.debts.values()].filter(d => group.has(d.organization));
  assert.deepEqual(debts.map(d => [d.side, d.document, D.debtAt(d, '2017-03-01'), D.debtAt(d)]).sort(), [
    ['advanceReceived', '', 700, 700], ['payable', '', 0, -47000], ['payable', FX_PURCHASE, 0, 47000], ['payable', PURCHASE, 5000, 3000], ['receivable', SALE1, 0, 0], ['receivable', SALE2, 1120, 1120],
  ].sort());
  assert.deepEqual([...data.otherDocuments].sort(), [['ВозвратЗарплатыРаботниковОрганизаций', 1], ['ЗакрытиеМесяца', 2], ['ПринятиеКУчетуОС', 3], ['СчетФактураВыданный', 4]]);
  const sale2 = data.documents.find(d => d.ref === SALE2);
  assert.equal(sale2.amount, 1120, 'VAT is added when the amounts exclude it');
  assert.equal(sale2.lines.length, 2);
  assert.equal(data.lastEntry, '2018-03-31');
  // Stock at the end of 2017: goods 100 − 10 (head) − 5 (branch), flour 50; the 1360 reserve is not stock.
  const stock = D.stockAt(data, P.organizationGroup(data, LLP), '2017-12');
  assert.deepEqual(stock.get(GOODS), { quantity: 85, amount: 3230 });
  assert.deepEqual(stock.get(FLOUR), { quantity: 50, amount: 5000 });
  assert.deepEqual(D.stockAt(data, new Set([LLP]), '2016-12').get(GOODS), { quantity: 100, amount: 3800 });
  assert.equal(D.stockAt(data, new Set([IP]), '2017-12').size, 0);
  assert.equal(data.settlements.byDocument.get(SALE1), 0);
  assert.equal(data.settlements.byDocument.get(SALE2), 1120);
});

test('1C dump: only «Бухгалтерия для Казахстана» archives are accepted', async () => {
  await assert.rejects(D.readDump(archive({ configuration: 'БухгалтерияПредприятия' })), /БухгалтерияПредприятия.*Excel/);
  await assert.rejects(D.readDump(zip([['a.txt', 'x']])), /DumpInfo\.xml/);
  await assert.rejects(D.readDump(new Blob(['not a zip'])), /ZIP/);
});

test('1C dump plan: records for the organization with its branches', async () => {
  const data = await D.readDump(archive());
  const plan = P.planDump(data, NOTHING, { ...OPTIONS, newId: ids() });

  // In the order of the short names in 1C: «Мир ТОО», «Радуга ООО», «Сидоров ИП».
  assert.deepEqual(plan.clients.map(r => [r.name, r.action]), [['ТОО "Без номера"', 'error'], ['ТОО "Мир"', 'add'], ['ООО "Радуга"', 'add'], ['ИП Сидоров', 'add']]);
  assert.match(plan.clients[0].message, /^Нет БИН\/ИИН\. Заполните его в карточке контрагента в 1С/);
  // A non-resident comes with its country and tax number, without a БИН/ИИН.
  assert.deepEqual([plan.clients[2].message, plan.clients[2].record], ['Нерезидент: Российская Федерация, налоговый номер 7701234567',
    { type: 'other', other_type: 'ООО', name: 'ООО "Радуга"', bin_iin: '', country: 'RU', foreign_tax_id: '7701234567', phone: null, email: null, address: null, contact_person: null, notes: null }]);
  assert.equal(P.planDump(data, { ...NOTHING, clientBins: new Set(['RU|ооо "радуга"']) }, OPTIONS).clients[2].message, 'Такой нерезидент уже есть в Suzu');
  assert.deepEqual(plan.clients[1].record, { type: 'too', other_type: '', name: 'ТОО "Мир"', bin_iin: '100440010814', country: 'KZ', foreign_tax_id: '', phone: '+7 701 111 2233', email: 'mir@example.kz', address: 'Алматы, Абая 1', contact_person: null, notes: null });
  assert.equal(plan.clients[3].record.type, 'ip');
  assert.equal(plan.clients[3].record.notes, 'поставщик муки');

  assert.deepEqual(plan.inventory.map(r => r.record), [
    { id: 'id-1', code: '00000000033', name: 'Беляши', category: 'Выпечка', quantity: 95, price: 38, value: 3610, color: 'Не указан', status: 'В наличии', source1c: GOODS },
    { id: 'id-2', code: 'M-1', name: 'Мука пшеничная', category: 'Без группы', quantity: 50, price: 100, value: 5000, color: 'Не указан', status: 'В наличии', source1c: FLOUR },
  ]);

  assert.deepEqual(plan.employees.map(r => [r.action, r.message]), [['add', undefined], ['skip', 'Ещё одно место работы того же человека (совместительство)'], ['skip', 'Уволен 31.05.2017']]);
  assert.deepEqual(plan.employees[0].record, { id: 'id-3', name: 'Абаев Булат Омарович', position: 'Кассир', employmentType: 'Полная ставка', salary: 85000, hireDate: '2013-07-01', avatarText: 'АБ', source1c: EMP, basicDeduction: false },
    'the application in force today withdraws the basic deduction');

  const contracts = Object.fromEntries(plan.contracts.map(r => [r.name.split(' — ')[0], r]));
  assert.equal(contracts['Без договора'].action, 'skip');
  assert.equal(contracts['Договор для оплаты сборов'].action, 'skip');
  const sale = contracts['№ 7 от 10.01.2017'].record;
  assert.deepEqual([sale.number, sale.date, sale.startDate, sale.endDate, sale.direction, sale.status, sale.counterparty, sale.counterpartyBinIin, sale.counterpartyAddress, sale.amount, sale.source1c],
    ['7', '2017-01-10', '2017-01-10', '2017-12-31', 'sale', 'completed', 'ТОО "Мир"', '100440010814', 'Алматы, Абая 1', 0, SALE_CONTRACT]);
  // «Прочее» used only by purchases is a purchase contract; its date comes from the name.
  const purchase = contracts['Поставка муки № 12 от 01.02.2017'].record;
  assert.deepEqual([purchase.direction, purchase.date, purchase.number, purchase.endDate, purchase.status, purchase.counterpartyKind], ['purchase', '2017-02-01', 'Поставка муки № 12 от 01.02.2017', '', 'active', 'ip']);

  assert.deepEqual(plan.sales.map(r => [r.action, r.message]), [
    ['add', undefined],
    ['add', 'Ставка НДС не перенесена: в документе ставка, которой нет в Suzu (например, 12%)'],
    ['skip', 'Передача между головной организацией и филиалом'],
    ['add', 'ставка 16%'],
    ['add', 'ставка без НДС'],
    ['add', 'возврат уменьшает доход и НДС периода возврата; к документу «Реализация РМШ-1 от 14.01.2017»'],
  ]);
  // A return keeps a positive amount and is marked: taxes and reports count it with a minus.
  assert.deepEqual(plan.sales[5].record, { id: plan.sales[5].record.id, date: '25.03.2017', amount: 116, status: 'оплачено', vatRate: '16', vatAmount: 16, isReturn: true, source1c: SALE_RETURN, invoiceNumber: 'РМШ-1', client: 'ТОО "Мир"', paymentMethod: 'Банк' });
  // A document at two rates becomes two sales, one per rate, with the total split by the lines.
  assert.equal(plan.sales[3].name, 'Акт об оказании услуг РМШ-1 от 10.03.2017, ТОО "Мир" (часть 1/2)');
  assert.deepEqual(plan.sales.slice(3, 5).map(r => [r.record.invoiceNumber, r.record.amount, r.record.vatRate, r.record.vatAmount, r.record.status, r.record.source1c]), [
    ['РМШ-1 (часть 1/2)', 2320, '16', 320, 'оплачено', `${ACT}|16`], ['РМШ-1 (часть 2/2)', 500, 'none', 0, 'оплачено', `${ACT}|none`],
  ]);
  assert.deepEqual(plan.sales[0].record, { id: plan.sales[0].record.id, date: '14.01.2017', amount: 1160, status: 'оплачено', vatRate: '16', vatAmount: 160, contractId: sale.id, source1c: SALE1, invoiceNumber: 'РМШ-1', client: 'ТОО "Мир"', paymentMethod: 'Банк' });
  assert.equal(plan.sales[1].record.status, 'ожидание');
  assert.equal(plan.sales[1].record.vatRate, undefined);
  assert.deepEqual(plan.expenses.map(r => r.record && [r.record.title, r.record.category, r.record.amount, r.record.status, r.record.vatRate, r.record.contractId]), [
    ['ИП Сидоров, документ РМШ-10', 'Товары и материалы', 5000, 'ожидание', 'none', purchase.id],
    ['ИП Сидоров: Доставка муки, документ РМШ-1', 'Услуги', 800, 'ожидание', 'none', purchase.id],
    ['Авансовый отчёт РМШ-1, Абаев Булат Омарович, ИП Сидоров: Хозяйственные нужды', 'Подотчётные расходы', 1500, 'оплачено', 'none', undefined],
    ['ИП Сидоров, документ РМШ-11', 'Товары и материалы', 47000, 'ожидание', 'none', undefined],
    ['Возврат поставщику ИП Сидоров, документ РМШ-2', 'Товары и материалы', 1000, 'оплачено', 'none', undefined],
    undefined,
    ['Таможенная пошлина и сборы, ГТД 55501/280317/0000001', 'Таможенные платежи', 700, 'оплачено', 'none', undefined],
    ['НДС на импорт, ГТД 55501/280317/0000001', 'Таможенные платежи', 1260, 'оплачено', undefined, undefined],
    ['НДС на импорт, заявление о ввозе из ЕАЭС 777/290317/1', 'Таможенные платежи', 600, 'оплачено', undefined, undefined],
  ]);
  // Import VAT is a record of its own: the whole amount is VAT for offset, with its base.
  assert.deepEqual(plan.expenses.slice(7).map(r => [r.record.importVat, r.record.customsValue, r.record.source1c]), [[true, 10500, `${CUSTOMS}|vat`], [true, 5000, `${EAEU}|vat`]]);
  assert.match(plan.expenses[6].message, /^пошлина 500 ₸, сбор 200 ₸; НДС методом зачёта 120 ₸ не переносится/);
  const again = P.planDump(data, { ...NOTHING, expenses: plan.expenses.filter(r => r.record).map(r => r.record) }, OPTIONS);
  assert.deepEqual(again.expenses.filter(r => /^(ГТД|Заявление о ввозе)/.test(r.name)).map(r => [r.action, r.message]), [['skip', 'Уже перенесён'], ['skip', 'Уже перенесён']], 'transferred import is known by its document');
  assert.deepEqual([plan.expenses[4].record.isReturn, plan.expenses[4].message], [true, 'возврат уменьшает расходы и НДС в зачёт периода возврата; к документу «Поступление РМШ-10 от 01.02.2017»']);
  assert.deepEqual([plan.expenses[5].action, plan.expenses[5].message], ['skip', 'Возврат давальческого сырья после переработки: это не покупка, расходы не меняются']);
  assert.equal(plan.expenses[3].message, 'в валюте: 100 USD, в тенге по курсу 1С 47\u00a0000 ₸');
  // Several rates of which one is not used in Suzu (12%): the document is kept whole, without a rate.
  assert.equal(P.vatParts(data, { lines: [{ vatRate: [...data.vatRates].find(([, v]) => v.rate === 12)[0], amount: 100, vat: 0 }, { vatRate: '', amount: 50, vat: 0 }], vatIncluded: true }, 150), null);
});

test('1C dump plan: bank and cash operations come out at the 1C balances', async () => {
  const data = await D.readDump(archive());
  const plan = P.planDump(data, NOTHING, { ...OPTIONS, newId: ids() });
  assert.deepEqual(plan.money, { day: '2017-03-31', bank: 54660, cash: 3000 });
  assert.deepEqual(plan.transactions.map(r => [r.action, r.record && [r.record.date, r.record.type, r.record.amount, r.record.paymentMethod, r.record.category]]), [
    ['add', ['01.01.2017', 'income', 5000, 'Наличные', 'Начальный остаток']],
    ['add', ['01.01.2017', 'income', 100000, 'Банковский перевод', 'Начальный остаток']],
    ['add', ['20.01.2017', 'income', 1160, 'Банковский перевод', 'Продажи']],
    ['add', ['10.02.2017', 'expense', 2000, 'Наличные', 'Подотчётные суммы']],
    ['add', ['01.03.2017', 'expense', 47000, 'Банковский перевод', 'Оплата поставщикам']],
    ['add', ['31.03.2017', 'income', 500, 'Банковский перевод', 'Курсовая разница']],
    ['skip', undefined],
  ]);
  const balance = method => plan.transactions.filter(r => r.record?.paymentMethod === method).reduce((s, r) => s + (r.record.type === 'income' ? r.record.amount : -r.record.amount), 0);
  assert.deepEqual([balance('Наличные'), balance('Банковский перевод')], [plan.money.cash, plan.money.bank]);
  assert.deepEqual(plan.transactions[2].record, { id: plan.transactions[2].record.id, description: 'ТОО "Мир" — Оплата по счёту 1', category: 'Продажи', date: '20.01.2017', amount: 1160, type: 'income', paymentMethod: 'Банковский перевод', reference: 'РМШ-1', source1c: `${PAY_IN}|bank` });
  assert.match(plan.transactions[4].message, /в валюте, сумма в тенге по курсу 1С/);
  assert.match(plan.transactions[6].message, /1020/);
  assert.deepEqual([P.moneyCategory('ПеречислениеПенсионныхВзносов'), P.moneyCategory('ВзносНаличнымиВБанк'), P.moneyCategory('ВыплатаЗаработнойПлатыПоВедомостям'), P.moneyCategory('ПриходДенежныхСредствПрочее')],
    ['Налоги и взносы', 'Перемещение денег', 'Зарплаты', 'Прочее']);
  // The entrepreneur has no money documents.
  assert.deepEqual(P.planDump(data, NOTHING, { ...OPTIONS, organization: IP }).transactions, []);
});

test('1C dump plan: payroll of supported years, powers of attorney, invoices and what stays in 1C', async () => {
  const data = await D.readDump(archive());
  const plan = P.planDump(data, NOTHING, { ...OPTIONS, newId: ids() });
  // 2017 stays in 1C; January 2026 joins the head organization and the branch job of the same person.
  assert.deepEqual(plan.payroll.map(r => [r.name, r.action]), [['Зарплата за май 2017', 'skip'], ['Зарплата за январь 2026', 'add'], ['Зарплата за март 2026', 'add']]);
  assert.match(plan.payroll[0].message, /2017 год остаётся в 1С/);
  const january = plan.payroll[1].record;
  const employee = plan.employees[0].record;
  assert.deepEqual([january.period, january.status, january.employees, january.totalSalary], ['Январь 2026', 'Ожидается', 1, 300000]);
  assert.deepEqual(january.employeeEntries.map(e => [e.id, e.name, e.position, e.grossSalary, e.applyBasicDeduction]), [[employee.id, 'Абаев Булат Омарович', 'Кассир', 300000, true]]);
  // January: the deduction 1C applied in its IIT calculation. March has no IIT calculated in 1C yet: the application in force, which withdraws it.
  assert.deepEqual(plan.payroll[2].record.employeeEntries.map(e => e.applyBasicDeduction), [false]);
  assert.equal(D.basicDeductionAt(data, new Set([LLP]), PERSON, '2026-02'), true);
  assert.equal(D.basicDeductionAt(data, new Set([LLP]), PERSON, '2026-05'), false, 'an unposted application is ignored');
  assert.equal(D.basicDeductionAt(data, new Set([LLP]), PERSON, '2025-12'), undefined);
  assert.equal(D.basicDeductionAt(data, new Set([IP]), PERSON, '2026-02'), undefined, 'another organization');
  const [expected] = recalculatePayrolls([{ ...january, status: 'Ожидается' }]);
  assert.deepEqual([january.taxes, january.netPayout], [expected.taxes, expected.netPayout]);
  assert.ok(january.taxes > 0 && Math.abs(january.taxes + january.netPayout - january.totalSalary) < 0.01);
  assert.match(plan.payroll[1].message, /удержания: Suzu [\d\s]+ ₸, 1С 17\s500 ₸/);
  // A month that is already in Suzu is not replaced.
  const again = P.planDump(data, { ...NOTHING, payroll: [january] }, OPTIONS);
  assert.deepEqual(again.payroll.map(r => r.action), ['skip', 'skip', 'add']);

  assert.deepEqual(plan.attorneys.map(r => r.record), [{ id: plan.attorneys[0].record.id, number: 'РМШ-1', recipient: 'Абаев Булат Омарович', goods: 'Мука пшеничная — 10 (от ИП Сидоров)', date: '04.03.2017', expiryDate: '14.03.2017', recipientType: 'individual', source1c: ATTORNEY }]);
  assert.deepEqual(plan.invoices.map(r => r.record), [{ number: 'РМШ-1', client: 'ТОО "Мир"', date: '2017-01-10', due_date: null, amount: 1160, status: 'Оплачен', vat_rate: '16', vat_amount: 160, source1c: INVOICE }]);
  // Known by the 1C reference; an invoice saved before the reference was kept, by number and customer.
  assert.equal(P.planDump(data, { ...NOTHING, invoices: [{ number: 'другой', client: 'ТОО "Мир"', source1c: INVOICE }] }, OPTIONS).invoices[0].message, 'Уже перенесён');
  assert.equal(P.planDump(data, { ...NOTHING, invoices: [{ number: 'РМШ-1', client: 'ТОО "Мир"', source1c: null }] }, OPTIONS).invoices[0].message, 'Такой счёт уже есть в Suzu');
  assert.equal(P.planDump(data, { ...NOTHING, invoices: [{ number: 'РМШ-1', client: 'ТОО "Мир"', source1c: '00000000-0000-0000-0000-000000000999' }] }, OPTIONS).invoices[0].action, 'add', 'another 1C invoice with the same number');
  const nonPayer = P.planDump(data, NOTHING, { ...OPTIONS, company: { vat_payer: false } }).invoices[0].record;
  assert.deepEqual([nonPayer.vat_rate, nonPayer.vat_amount], [undefined, undefined], '16% is not put on an invoice of a non-payer');

  assert.deepEqual(plan.notTransferred.map(n => [n.label, n.count]), [['Счета-фактуры и ЭСФ', 4], ['Основные средства и НМА', 3], ['Служебные документы 1С', 2], ['Кадровые и зарплатные документы', 1]]);
});

test('1C dump plan: balances on the start day, documents from it', async () => {
  const data = await D.readDump(archive());
  const start = '2017-03-01';
  const plan = P.planDump(data, NOTHING, { ...OPTIONS, start, newId: ids() });
  const saleContract = plan.contracts.find(r => r.record?.source1c === SALE_CONTRACT).record;
  const purchaseContract = plan.contracts.find(r => r.record?.source1c === PURCHASE_CONTRACT).record;

  // Debts on March 1: the branch's sale is unpaid, the purchase partly offset later, the advance only listed.
  assert.deepEqual(plan.debts.map(r => [r.name, r.action, r.message]), [
    ['Долг поставщику: ИП Сидоров, Поступление РМШ-10 от 01.02.2017', 'add', '5\u00a0000 ₸ на 01.03.2017; осталось 3\u00a0000 ₸ по данным 1С'],
    ['Аванс от покупателя: ТОО "Мир", договор № 7 от 10.01.2017', 'skip', '700 ₸ на 01.03.2017: в Suzu нет записи для авансов, учтите его при следующей продаже'],
    ['Долг покупателя: ТОО "Мир", Реализация РМШ-2 от 20.02.2017', 'add', '1\u00a0120 ₸ на 01.03.2017; не погашен в 1С'],
  ]);
  assert.deepEqual(plan.debts[0].record, { collection: 'expenses', record: {
    id: plan.debts[0].record.record.id, date: '01.02.2017', amount: 5000, status: 'ожидание', contractId: purchaseContract.id, openingBalance: true,
    source1c: `opening|${LLP}|payable|${SUPPLIER}|${PURCHASE_CONTRACT}|${PURCHASE}|${start}`, title: 'Долг поставщику ИП Сидоров, Поступление РМШ-10 от 01.02.2017', category: 'Начальный долг',
  } });
  assert.deepEqual(plan.debts[2].record, { collection: 'sales', record: {
    id: plan.debts[2].record.record.id, date: '20.02.2017', amount: 1120, status: 'ожидание', contractId: saleContract.id, openingBalance: true,
    source1c: `opening|${BRANCH}|receivable|${BUYER}|${SALE_CONTRACT}|${SALE2}|${start}`, invoiceNumber: 'РМШ-2', client: 'ТОО "Мир"', paymentMethod: 'Банк',
  } });

  // Documents dated from the start day only; money opens with the balance of February 28.
  assert.deepEqual(plan.sales.map(r => r.name), ['Реализация РМШ-4 от 02.03.2017, ТОО "Мир"', 'Акт об оказании услуг РМШ-1 от 10.03.2017, ТОО "Мир" (часть 1/2)', 'Акт об оказании услуг РМШ-1 от 10.03.2017, ТОО "Мир" (часть 2/2)', 'Возврат от покупателя РМШ-1 от 25.03.2017, ТОО "Мир"']);
  assert.deepEqual(plan.expenses.map(r => r.name), ['Поступление РМШ-11 от 20.03.2017, ИП Сидоров', 'Возврат поставщику РМШ-2 от 26.03.2017, ИП Сидоров', 'Возврат поставщику РМШ-3 от 27.03.2017, ИП Сидоров',
    'ГТД (импорт) РМШ-1 от 28.03.2017: пошлина и сборы', 'ГТД (импорт) РМШ-1 от 28.03.2017: НДС на импорт', 'Заявление о ввозе из ЕАЭС РМШ-1 от 29.03.2017: НДС на импорт']);
  assert.deepEqual(plan.transactions.map(r => [r.name, r.record?.amount]), [
    ['Остаток на 01.03.2017: касса', 3000], ['Остаток на 01.03.2017: банк', 101160],
    ['Платёжное поручение РМШ-1 от 01.03.2017, ООО "Радуга"', 47000], ['Закрытие месяца от 31.03.2017', 500],
  ]);
  assert.equal(plan.transactions[0].record.source1c, `opening|${LLP}|cash|${start}`);
  assert.deepEqual([plan.attorneys.length, plan.invoices.length, plan.stockDay], [1, 0, '2018-03-31']);

  // Loading again with another start day would double the balances: they are refused, with the earlier day.
  const saved = rows => rows.filter(r => r.record).map(r => r.record);
  const existing = { ...NOTHING, transactions: saved(plan.transactions), sales: saved(plan.debts).filter(d => d.collection === 'sales').map(d => d.record), expenses: saved(plan.debts).filter(d => d.collection === 'expenses').map(d => d.record) };
  const other = P.planDump(data, existing, { ...OPTIONS, start: '2017-01-01' });
  assert.equal(other.previousStart, start);
  assert.ok(other.transactions.filter(r => r.action !== 'skip').every(r => r.action === 'error' && /уже перенесены на 01\.03\.2017/.test(r.message)));
  assert.equal(other.sales.find(r => r.name.startsWith('Реализация РМШ-1')).action, 'error', 'a document before the earlier start is already a debt');
  const same = P.planDump(data, existing, { ...OPTIONS, start });
  assert.equal(same.previousStart, null);
  assert.deepEqual([same.debts.map(r => r.action), same.transactions.map(r => r.action)], [['skip', 'skip', 'skip'], ['skip', 'skip', 'skip', 'skip']]);
  assert.equal(P.planDump(data, { ...NOTHING, transactions: [{ source1c: `opening|${LLP}|bank` }] }, OPTIONS).previousStart, '', 'balances of the version without a day');

  // A contract that ended before the start and has no debt is not needed.
  const late = P.planDump(data, NOTHING, { ...OPTIONS, start: '2018-01-01' });
  assert.equal(late.contracts.find(r => r.name.startsWith('№ 7')).action, 'add', 'the branch still owes under it');
  assert.equal(late.debts.filter(r => r.action === 'add').length, 3);
});

test('1C dump plan: mid-year start carries the taxable income of the year into payroll', async () => {
  const data = await D.readDump(archive());
  const plan = P.planDump(data, NOTHING, { ...OPTIONS, start: '2026-03-01', newId: ids() });
  assert.deepEqual(plan.payroll.map(r => [r.name, r.action]), [['Зарплата за март 2026', 'add']]);
  const [entry] = plan.payroll[0].record.employeeEntries;
  const january = calculateKazakhstanTaxes({ grossSalary: 300000, year: 2026, applyBasicDeduction: true });
  assert.equal(entry.openingTaxableIncome, january.taxableIncome);
  assert.ok(entry.openingTaxableIncome > 0);
  const [expected] = recalculatePayrolls([{ ...plan.payroll[0].record, status: 'Ожидается' }]);
  assert.equal(plan.payroll[0].record.taxes, expected.taxes);
});

test('1C dump plan: loading the same archive again adds nothing', async () => {
  const data = await D.readDump(archive());
  const first = P.planDump(data, NOTHING, { ...OPTIONS, newId: ids() });
  const saved = rows => rows.filter(r => r.record).map(r => r.record);
  const existing = {
    clientBins: require('../src/utils/import1c/excel.ts').clientKeys(saved(first.clients)),
    inventory: saved(first.inventory).map(i => ({ ...i, quantity: 1, value: i.price })),
    employees: saved(first.employees), contracts: saved(first.contracts), sales: saved(first.sales), expenses: saved(first.expenses),
    transactions: saved(first.transactions), payroll: saved(first.payroll), attorneys: saved(first.attorneys), invoices: saved(first.invoices),
  };
  const again = P.planDump(data, existing, { ...OPTIONS, newId: ids() });
  for (const section of ['clients', 'employees', 'contracts', 'debts', 'sales', 'expenses', 'transactions', 'payroll', 'attorneys', 'invoices']) {
    assert.equal(again[section].filter(r => r.action === 'add').length, 0, section);
  }
  // Stock is updated in place, keeping the record id.
  assert.deepEqual(again.inventory.map(r => [r.action, r.record.id, r.record.quantity]), [['update', 'id-1', 95], ['update', 'id-2', 50]]);
});

test('1C dump plan: VAT on sales of a non-payer, entrepreneur organization, document numbers', async () => {
  const data = await D.readDump(archive());
  const nonPayer = P.planDump(data, NOTHING, { ...OPTIONS, company: { vat_payer: false, entity_type: 'too' } });
  assert.equal(nonPayer.sales[0].record.vatRate, undefined, '16% is not put on a sale of a non-payer');
  assert.equal(nonPayer.contracts.find(r => r.record?.direction === 'sale').record.vatRate, 'none');
  const ip = P.planDump(data, NOTHING, { ...OPTIONS, organization: IP });
  assert.deepEqual(ip.sales.map(r => [r.record.invoiceNumber, r.record.vatRate, r.record.status]), [['ИП-1', 'none', 'оплачено']]);
  assert.equal(ip.inventory.length, 0);
  assert.equal(ip.employees.length, 0);
  assert.deepEqual(['ТДЛ00000012', '0000045', 'А-17', 'Б 0003', ''].map(P.documentNumber), ['ТДЛ-12', '45', 'А-17', 'Б-3', '']);
});
