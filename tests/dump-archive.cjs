// A data_dump.zip laid out like the one «Бухгалтерия для Казахстана» 3.0 saves (1cFresh dump 1.0.2.1:
// PackageContents.xml, DumpInfo.xml, Data/<uuid>.xml with <DumpElement> objects). Names, numbers and
// references are made up. Used by the unit and browser tests of the transfer from 1C.
const { zip } = require('./zip-writer.cjs');

const NS = 'xmlns:cc="http://v8.1c.ru/8.1/data/enterprise/current-config" xmlns:ns="http://v8.1c.ru/8.1/data/enterprise" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const EMPTY = '00000000-0000-0000-0000-000000000000';
const g = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const fields = obj => Object.entries(obj).map(([k, v]) => {
  if (Array.isArray(v)) return v.map(row => `<cc:${k}>${fields(row)}</cc:${k}>`).join('');
  if (v && typeof v === 'object') return `<cc:${k} xsi:type="${v.type}">${v.value}</cc:${k}>`;
  return v === '' ? `<cc:${k}/>` : `<cc:${k}>${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}</cc:${k}>`;
}).join('\n');
const dataFile = (tag, objects) => `﻿<?xml version="1.0" encoding="UTF-8"?>\n<Data ${NS} Type="InfobaseData">${objects.map(o => `<DumpElement><cc:${tag}>${fields(o)}</cc:${tag}></DumpElement>`).join('\n')}</Data>`;

const LLP = g(1), BRANCH = g(2), IP = g(3);
const ACC = { 1330: g(101), 1360: g(102), 1210: g(103), 3310: g(104), 6010: g(105), 1030: g(106), 1040: g(107), 1010: g(108), 3510: g(109) };
const KZT = g(801), USD = g(802);
const BUYER = g(201), SUPPLIER = g(202), FOREIGN = g(203);
const GOODS = g(301), FLOUR = g(302), SERVICE = g(303), FOLDER = g(304);
const VAT12 = g(401), VAT16 = g(402), NOVAT = g(403);
const SALE_CONTRACT = g(501), PURCHASE_CONTRACT = g(502), WITHOUT = g(503), OTHER = g(504);
const SALE1 = g(601), SALE2 = g(602), PURCHASE = g(603), TRANSFER = g(604);
const PERSON = g(701), PERSON2 = g(702), EMP = g(711), EMP2 = g(712), EMP3 = g(713), POSITION = g(721);
const PAY_IN = g(611), CASH_OUT = g(612), CARD = g(613), PAY_USD = g(614), CLOSING = g(615), OPENING = g(616);
const ATTORNEY = g(631), INVOICE = g(632), ADVANCE = g(641), EXTRA_COSTS = g(642), ACT = g(643), FX_PURCHASE = g(644);
const SALE_RETURN = g(645), PURCHASE_RETURN = g(646), RAW_RETURN = g(647), CUSTOMS = g(648), EAEU = g(649);

const record = (period, dr, cr, sum, extra = {}) => ({
  Recorder: extra.recorder ? { type: 'cc:DocumentRef.' + extra.recorder[0], value: extra.recorder[1] } : { type: 'cc:DocumentRef.ОперацияБух', value: g(999) }, Period: period + 'T12:00:00', Active: 'true',
  AccountDr: dr.account, ...(dr.dims ? { ExtDimensionsDr: [dimensions(dr.dims)] } : {}),
  AccountCr: cr.account, ...(cr.dims ? { ExtDimensionsCr: [dimensions(cr.dims)] } : {}),
  Организация: extra.org ?? LLP, Сумма: sum, КоличествоDr: extra.qtyDr ?? '', КоличествоCr: extra.qtyCr ?? '',
});
// ExtDimensions hold Type/Value pairs; only the xsi:type of a value matters for the import.
const dimensions = dims => dims.reduce((o, [type, value], i) => ({ ...o, [`Type${i}`]: g(900 + i), [`Value${i}`]: { type: 'cc:' + type, value } }), {});
const registerFile = records => dataFile('AccountingRegisterRecordSet.Типовой', [{ Filter: '', Record: records }])
  // fields() writes Type0/Value0…; the dump writes repeated <Type>/<Value> elements.
  .replace(/<(\/?)cc:(Type|Value)\d+/g, '<$1cc:$2');

function archive({ configuration = 'БухгалтерияДляКазахстана' } = {}) {
  const files = {
    'ПланСчетов.Типовой': dataFile('ChartOfAccountsObject.Типовой', Object.entries(ACC).map(([code, ref]) => ({ Ref: ref, DeletionMark: 'false', Code: code, Description: 'Счёт ' + code }))),
    'Справочник.Валюты': dataFile('CatalogObject.Валюты', [{ Ref: KZT, DeletionMark: 'false', Code: '398', Description: 'KZT' }, { Ref: USD, DeletionMark: 'false', Code: '840', Description: 'USD' }]),
    'Справочник.КлассификаторСтранМира': dataFile('CatalogObject.КлассификаторСтранМира', [
      { Ref: g(811), DeletionMark: 'false', Code: '643', Description: 'РОССИЯ', НаименованиеПолное: 'Российская Федерация', КодАльфа2: 'RU', КодАльфа3: 'RUS' },
      { Ref: g(812), DeletionMark: 'false', Code: '398', Description: 'КАЗАХСТАН', НаименованиеПолное: 'Республика Казахстан', КодАльфа2: 'KZ', КодАльфа3: 'KAZ' },
    ]),
    'Справочник.Организации': dataFile('CatalogObject.Организации', [
      { Ref: LLP, DeletionMark: 'false', Description: 'Ромашка', ГоловнаяОрганизация: LLP, ИдентификационныйНомер: '100740567355', НаименованиеПолное: 'ТОО "Ромашка"', ЮрФизЛицо: 'ЮрЛицо', СерияСвидетельстваПоНДС: '12345', НомерСвидетельстваПоНДС: '1234567' },
      { Ref: BRANCH, DeletionMark: 'false', Description: 'Ромашка-Юг (филиал)', ГоловнаяОрганизация: LLP, ИдентификационныйНомер: '101241155910', НаименованиеПолное: 'Филиал ТОО "Ромашка"', ЮрФизЛицо: 'ЮрЛицо', СерияСвидетельстваПоНДС: '', НомерСвидетельстваПоНДС: '' },
      { Ref: IP, DeletionMark: 'false', Description: 'ИП Петров', ГоловнаяОрганизация: IP, ИдентификационныйНомер: '760517100421', НаименованиеПолное: 'ИП Петров Пётр', ЮрФизЛицо: 'ФизЛицо', СерияСвидетельстваПоНДС: '', НомерСвидетельстваПоНДС: '' },
    ]),
    'Справочник.Контрагенты': dataFile('CatalogObject.Контрагенты', [
      { IsFolder: 'true', Ref: g(299), DeletionMark: 'false', Description: 'Покупатели' },
      { IsFolder: 'false', Ref: BUYER, DeletionMark: 'false', Description: 'Мир ТОО', ИдентификационныйКодЛичности: '100440010814', НаименованиеПолное: 'ТОО "Мир"', ЮрФизЛицо: 'ЮрЛицо', ИндивидуальныйПредпринимательАдвокатЧастныйНотариус: 'false', Комментарий: '' },
      { IsFolder: 'false', Ref: SUPPLIER, DeletionMark: 'false', Description: 'Сидоров ИП', ИдентификационныйКодЛичности: '760720402639', НаименованиеПолное: 'ИП Сидоров', ЮрФизЛицо: 'ФизЛицо', ИндивидуальныйПредпринимательАдвокатЧастныйНотариус: 'true', Комментарий: 'поставщик муки' },
      // A non-resident: no БИН/ИИН, a country and a tax number there.
      { IsFolder: 'false', Ref: FOREIGN, DeletionMark: 'false', Description: 'Радуга ООО', ИдентификационныйКодЛичности: '', НаименованиеПолное: 'ООО "Радуга"', ЮрФизЛицо: 'ЮрЛицо', ИндивидуальныйПредпринимательАдвокатЧастныйНотариус: 'false', Комментарий: '', СтранаРезидентства: g(811), НомерНалоговойРегистрацииВСтранеРезидентства: '7701234567' },
      // A resident without a БИН/ИИН: an error to fix in 1C.
      { IsFolder: 'false', Ref: g(205), DeletionMark: 'false', Description: 'Без номера ТОО', ИдентификационныйКодЛичности: '', НаименованиеПолное: 'ТОО "Без номера"', ЮрФизЛицо: 'ЮрЛицо', ИндивидуальныйПредпринимательАдвокатЧастныйНотариус: 'false', Комментарий: '', СтранаРезидентства: g(812) },
      { IsFolder: 'false', Ref: g(204), DeletionMark: 'true', Description: 'Удалённый', ИдентификационныйКодЛичности: '990101300017', НаименованиеПолное: 'Удалённый', ЮрФизЛицо: 'ЮрЛицо', ИндивидуальныйПредпринимательАдвокатЧастныйНотариус: 'false', Комментарий: '' },
    ]),
    'Справочник.Номенклатура': dataFile('CatalogObject.Номенклатура', [
      { IsFolder: 'true', Ref: FOLDER, DeletionMark: 'false', Parent: EMPTY, Description: 'Выпечка' },
      { IsFolder: 'false', Ref: GOODS, DeletionMark: 'false', Parent: FOLDER, Code: '00000000033', Description: 'Беляши', Артикул: '', НаименованиеПолное: 'Беляши', Услуга: 'false' },
      { IsFolder: 'false', Ref: FLOUR, DeletionMark: 'false', Parent: EMPTY, Code: '00000000034', Description: 'Мука', Артикул: 'M-1', НаименованиеПолное: 'Мука пшеничная', Услуга: 'false' },
      { IsFolder: 'false', Ref: SERVICE, DeletionMark: 'false', Parent: EMPTY, Code: '00000000092', Description: 'Доставка', Артикул: '', НаименованиеПолное: 'Доставка', Услуга: 'true' },
    ]),
    'Справочник.ДолжностиОрганизаций': dataFile('CatalogObject.ДолжностиОрганизаций', [{ Ref: POSITION, DeletionMark: 'false', Description: 'Кассир' }]),
    'Справочник.ФизическиеЛица': dataFile('CatalogObject.ФизическиеЛица', [
      { IsFolder: 'false', Ref: PERSON, DeletionMark: 'false', Description: 'Абаев Булат Омарович' },
      { IsFolder: 'false', Ref: PERSON2, DeletionMark: 'false', Description: 'Иванова Анна Петровна' },
    ]),
    'Справочник.СотрудникиОрганизаций': dataFile('CatalogObject.СотрудникиОрганизаций', [
      { IsFolder: 'false', Ref: EMP, DeletionMark: 'false', Description: 'Абаев Булат Омарович (осн.)', Организация: LLP, Физлицо: PERSON, ВидЗанятости: 'ОсновноеМестоРаботы', ПостфиксНаименования: '(осн.)', ТекущаяДолжностьОрганизации: POSITION, ДатаПриемаНаРаботу: '2013-07-01T00:00:00', ДатаУвольнения: '0001-01-01T00:00:00' },
      { IsFolder: 'false', Ref: EMP2, DeletionMark: 'false', Description: 'Абаев Булат Омарович (совм.)', Организация: BRANCH, Физлицо: PERSON, ВидЗанятости: 'ВнутреннееСовместительство', ПостфиксНаименования: '(совм.)', ТекущаяДолжностьОрганизации: POSITION, ДатаПриемаНаРаботу: '2014-01-01T00:00:00', ДатаУвольнения: '0001-01-01T00:00:00' },
      { IsFolder: 'false', Ref: EMP3, DeletionMark: 'false', Description: 'Иванова Анна Петровна (осн.)', Организация: LLP, Физлицо: PERSON2, ВидЗанятости: 'ОсновноеМестоРаботы', ПостфиксНаименования: '(осн.)', ТекущаяДолжностьОрганизации: POSITION, ДатаПриемаНаРаботу: '2015-01-01T00:00:00', ДатаУвольнения: '2017-05-31T00:00:00' },
    ]),
    'Справочник.ДоговорыКонтрагентов': dataFile('CatalogObject.ДоговорыКонтрагентов', [
      { IsFolder: 'false', Ref: SALE_CONTRACT, DeletionMark: 'false', Owner: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Description: '№ 7 от 10.01.2017', Комментарий: '', Организация: LLP, ВидДоговора: 'СПокупателем', НомерДоговора: '7', ДатаДоговора: '2017-01-10T00:00:00', ДатаНачалаДействияДоговора: '0001-01-01T00:00:00', ДатаОкончанияДействияДоговора: '2017-12-31T00:00:00' },
      { IsFolder: 'false', Ref: PURCHASE_CONTRACT, DeletionMark: 'false', Owner: { type: 'cc:CatalogRef.Контрагенты', value: SUPPLIER }, Description: 'Поставка муки № 12 от 01.02.2017', Комментарий: '', Организация: LLP, ВидДоговора: 'Прочее', НомерДоговора: '', ДатаДоговора: '0001-01-01T00:00:00', ДатаНачалаДействияДоговора: '0001-01-01T00:00:00', ДатаОкончанияДействияДоговора: '0001-01-01T00:00:00' },
      { IsFolder: 'false', Ref: WITHOUT, DeletionMark: 'false', Owner: { type: 'cc:CatalogRef.Контрагенты', value: SUPPLIER }, Description: 'Без договора', Комментарий: '', Организация: LLP, ВидДоговора: 'СПоставщиком', НомерДоговора: '', ДатаДоговора: '0001-01-01T00:00:00', ДатаНачалаДействияДоговора: '0001-01-01T00:00:00', ДатаОкончанияДействияДоговора: '0001-01-01T00:00:00' },
      { IsFolder: 'false', Ref: OTHER, DeletionMark: 'false', Owner: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Description: 'Договор для оплаты сборов', Комментарий: '', Организация: LLP, ВидДоговора: 'Прочее', НомерДоговора: '', ДатаДоговора: '0001-01-01T00:00:00', ДатаНачалаДействияДоговора: '0001-01-01T00:00:00', ДатаОкончанияДействияДоговора: '0001-01-01T00:00:00' },
    ]),
    'Справочник.СтавкиНДС': dataFile('CatalogObject.СтавкиНДС', [
      { Ref: VAT12, DeletionMark: 'false', Description: '12%', Ставка: '12' },
      { Ref: VAT16, DeletionMark: 'false', Description: '16%', Ставка: '16' },
      { Ref: NOVAT, DeletionMark: 'false', Description: 'без НДС', Ставка: '0' },
    ]),
    'РегистрСведений.КонтактнаяИнформация': dataFile('InformationRegisterRecordSet.КонтактнаяИнформация', [{ Filter: '', Record: [
      { Объект: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Тип: 'Телефон', Представление: '+7 701 111 2233' },
      { Объект: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Тип: 'АдресЭлектроннойПочты', Представление: 'mir@example.kz' },
      { Объект: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Тип: 'Адрес', Представление: 'Алматы, Абая 1' },
      { Объект: { type: 'cc:CatalogRef.ФизическиеЛица', value: PERSON }, Тип: 'Телефон', Представление: 'не контрагент' },
    ] }]),
    'РегистрСведений.ПлановыеНачисленияРаботниковОрганизаций': dataFile('InformationRegisterRecordSet.ПлановыеНачисленияРаботниковОрганизаций', [{ Filter: '', Record: [
      { Period: '2016-01-01T00:00:00', Active: 'true', Сотрудник: EMP, Размер: '60000' },
      { Period: '2017-02-01T00:00:00', Active: 'true', Сотрудник: EMP, Размер: '85000' },
      { Period: '2017-02-01T00:00:00', Active: 'true', Сотрудник: EMP, Размер: '10' },
    ] }]),
    'Документ.РеализацияТоваровУслуг': dataFile('DocumentObject.РеализацияТоваровУслуг', [
      { Ref: SALE1, DeletionMark: 'false', Date: '2017-01-14T12:00:01', Number: 'РМШ00000001', Posted: 'true', ВидОперации: 'ПродажаКомиссия', ДоговорКонтрагента: SALE_CONTRACT, Комментарий: '', Контрагент: BUYER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '1160',
        Товары: [{ Номенклатура: GOODS, Количество: '10', Сумма: '1160', СтавкаНДС: VAT16, СуммаНДС: '160' }] },
      { Ref: SALE2, DeletionMark: 'false', Date: '2017-02-20T12:00:01', Number: 'РМШ00000002', Posted: 'true', ВидОперации: 'ПродажаКомиссия', ДоговорКонтрагента: SALE_CONTRACT, Комментарий: '', Контрагент: BUYER, Организация: BRANCH, СуммаВключаетНДС: 'false', СуммаДокумента: '1120',
        Товары: [{ Номенклатура: GOODS, Количество: '5', Сумма: '500', СтавкаНДС: VAT12, СуммаНДС: '60' }], Услуги: [{ Номенклатура: SERVICE, Содержание: 'Доставка', Количество: '1', Сумма: '500', СтавкаНДС: VAT12, СуммаНДС: '60' }] },
      { Ref: g(605), DeletionMark: 'false', Date: '2017-03-01T12:00:01', Number: 'РМШ00000003', Posted: 'false', ВидОперации: 'ПродажаКомиссия', ДоговорКонтрагента: SALE_CONTRACT, Комментарий: '', Контрагент: BUYER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '100', Товары: [] },
      { Ref: TRANSFER, DeletionMark: 'false', Date: '2017-03-02T12:00:01', Number: 'РМШ00000004', Posted: 'true', ВидОперации: 'ПередачаСтруктурномуПодразделению', ДоговорКонтрагента: OTHER, Комментарий: '', Контрагент: BUYER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '100', Товары: [{ Номенклатура: GOODS, Количество: '1', Сумма: '100', СтавкаНДС: VAT16, СуммаНДС: '13.79' }] },
      { Ref: g(606), DeletionMark: 'false', Date: '2017-03-05T12:00:01', Number: 'ИП00000001', Posted: 'true', ВидОперации: 'ПродажаКомиссия', ДоговорКонтрагента: EMPTY, Комментарий: '', Контрагент: BUYER, Организация: IP, СуммаВключаетНДС: 'true', СуммаДокумента: '300', Товары: [{ Номенклатура: GOODS, Количество: '1', Сумма: '300', СтавкаНДС: NOVAT, СуммаНДС: '0' }] },
    ]),
    // Returns: from the buyer of part of SALE1, to the supplier of part of PURCHASE, and a customer's raw material after processing.
    'Документ.ВозвратТоваровОтПокупателя': dataFile('DocumentObject.ВозвратТоваровОтПокупателя', [
      { Ref: SALE_RETURN, DeletionMark: 'false', Date: '2017-03-25T12:00:00', Number: 'РМШ00000001', Posted: 'true', ВидОперации: 'ВозвратТоваров', ДоговорКонтрагента: EMPTY, ДокументОснование: { type: 'cc:DocumentRef.РеализацияТоваровУслуг', value: SALE1 }, Комментарий: '', Контрагент: BUYER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '116', ВалютаДокумента: KZT,
        Товары: [{ Номенклатура: GOODS, Количество: '1', Сумма: '116', СтавкаНДС: VAT16, СуммаНДС: '16' }] },
    ]),
    'Документ.ВозвратТоваровПоставщику': dataFile('DocumentObject.ВозвратТоваровПоставщику', [
      { Ref: PURCHASE_RETURN, DeletionMark: 'false', Date: '2017-03-26T12:00:00', Number: 'РМШ00000002', Posted: 'true', ВидОперации: 'Покупка', ДоговорКонтрагента: EMPTY, ДокументОснование: { type: 'cc:DocumentRef.ПоступлениеТоваровУслуг', value: PURCHASE }, Комментарий: '', Контрагент: SUPPLIER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '1000', ВалютаДокумента: KZT,
        Товары: [{ Номенклатура: FLOUR, Количество: '10', Сумма: '1000', СтавкаНДС: NOVAT, СуммаНДС: '0' }] },
      { Ref: RAW_RETURN, DeletionMark: 'false', Date: '2017-03-27T12:00:00', Number: 'РМШ00000003', Posted: 'true', ВидОперации: 'ИзПереработки', ДоговорКонтрагента: EMPTY, ДокументОснование: EMPTY, Комментарий: '', Контрагент: SUPPLIER, Организация: LLP, СуммаВключаетНДС: 'false', СуммаДокумента: '75', ВалютаДокумента: KZT,
        Товары: [{ Номенклатура: FLOUR, Количество: '1', Сумма: '75', СтавкаНДС: NOVAT, СуммаНДС: '0' }] },
    ]),
    // Import: a customs declaration with duty, fee and VAT (one line by the offset method), and goods from the EAEU.
    'Документ.ГТДИмпорт': dataFile('DocumentObject.ГТДИмпорт', [
      { Ref: CUSTOMS, DeletionMark: 'false', Date: '2017-03-28T12:00:00', Number: 'РМШ00000001', Posted: 'true', Контрагент: SUPPLIER, Организация: LLP, НомерГТД: '55501/280317/0000001', ТаможенныйСбор: '200', СуммаДокумента: '11000',
        Товары: [
          { Номенклатура: FLOUR, ТаможеннаяСтоимость: '10000', СуммаПошлины: '500', СуммаПошлиныСпец: '0', СуммаСбора: '200', СуммаНДС: '1260', СтавкаНДС: VAT12, ВидНДС: 'НДС' },
          { Номенклатура: FLOUR, ТаможеннаяСтоимость: '1000', СуммаПошлины: '0', СуммаПошлиныСпец: '0', СуммаСбора: '0', СуммаНДС: '120', СтавкаНДС: VAT12, ВидНДС: 'НДСМетодомЗачета' },
        ] },
    ]),
    'Документ.ЗаявлениеОВвозеТоваровИУплатеКосвенныхНалогов': dataFile('DocumentObject.ЗаявлениеОВвозеТоваровИУплатеКосвенныхНалогов', [
      { Ref: EAEU, DeletionMark: 'false', Date: '2017-03-29T12:00:00', Number: 'РМШ00000001', Posted: 'true', Контрагент: SUPPLIER, Организация: LLP, РегистрационныйНомер: '777/290317/1', СуммаДокумента: '600',
        Товары: [{ Номенклатура: FLOUR, Сумма: '100', СтавкаНДС: VAT12, СуммаНДС: '600', ВидНДС: 'НДСОблагаемыйИмпорт' }] },
    ]),
    'Документ.ПоступлениеТоваровУслуг': dataFile('DocumentObject.ПоступлениеТоваровУслуг', [
      { Ref: PURCHASE, DeletionMark: 'false', Date: '2017-02-01T09:00:00', Number: 'РМШ00000010', Posted: 'true', ВидОперации: 'ПокупкаКомисия', ДоговорКонтрагента: PURCHASE_CONTRACT, Комментарий: '', Контрагент: SUPPLIER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '5000',
        Товары: [{ Номенклатура: FLOUR, Количество: '50', Сумма: '5000', СтавкаНДС: NOVAT, СуммаНДС: '0' }] },
      // In dollars: the tenge amount comes from the supplier's credit in the register.
      { Ref: FX_PURCHASE, DeletionMark: 'false', Date: '2017-03-20T09:00:00', Number: 'РМШ00000011', Posted: 'true', ВидОперации: 'ПокупкаКомисия', ДоговорКонтрагента: EMPTY, Комментарий: '', Контрагент: SUPPLIER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '100', ВалютаДокумента: USD,
        Товары: [{ Номенклатура: FLOUR, Количество: '10', Сумма: '100', СтавкаНДС: NOVAT, СуммаНДС: '0' }] },
    ]),
    'Документ.АктОбОказанииПроизводственныхУслуг': dataFile('DocumentObject.АктОбОказанииПроизводственныхУслуг', [
      // Two VAT rates in one document: Suzu keeps one rate per sale, so it is split.
      { Ref: ACT, DeletionMark: 'false', Date: '2017-03-10T12:00:00', Number: 'РМШ00000001', Posted: 'true', ДоговорКонтрагента: EMPTY, Контрагент: BUYER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '2820', ВалютаДокумента: KZT,
        Услуги: [{ Номенклатура: SERVICE, Содержание: 'Ремонт печи', Количество: '1', Сумма: '2320', СтавкаНДС: VAT16, СуммаНДС: '320' }, { Номенклатура: SERVICE, Содержание: 'Выезд мастера', Количество: '1', Сумма: '500', СтавкаНДС: NOVAT, СуммаНДС: '0' }] },
    ]),
    'Документ.ПоступлениеДопРасходов': dataFile('DocumentObject.ПоступлениеДопРасходов', [
      // The goods table distributes the cost over the goods bought: it is not a list of purchases.
      { Ref: EXTRA_COSTS, DeletionMark: 'false', Date: '2017-02-02T12:00:00', Number: 'РМШ00000001', Posted: 'true', ДоговорКонтрагента: PURCHASE_CONTRACT, Контрагент: SUPPLIER, Организация: LLP, Содержание: 'Доставка муки', Сумма: '800', СуммаНДС: '0', СтавкаНДС: NOVAT, СуммаВключаетНДС: 'true', СуммаДокумента: '800', ВалютаДокумента: KZT,
        Товары: [{ Номенклатура: FLOUR, Количество: '50', Сумма: '800' }] },
    ]),
    'Документ.АвансовыйОтчет': dataFile('DocumentObject.АвансовыйОтчет', [
      { Ref: ADVANCE, DeletionMark: 'false', Date: '2017-02-12T12:00:00', Number: 'РМШ00000001', Posted: 'true', ФизЛицо: PERSON, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '2000', НазначениеАванса: 'Хозяйственные нужды', ВалютаДокумента: KZT,
        Прочее: [{ Поставщик: SUPPLIER, Содержание: 'Такси', Сумма: '1500', СтавкаНДС: NOVAT, СуммаНДС: '0' }],
        ОплатаПоставщикам: [{ Контрагент: SUPPLIER, Сумма: '500' }] },
    ]),
    'Документ.ПлатежноеПоручениеВходящее': dataFile('DocumentObject.ПлатежноеПоручениеВходящее', [
      { Ref: PAY_IN, DeletionMark: 'false', Date: '2017-01-20T12:00:00', Number: 'РМШ00000001', Posted: 'true', Оплачено: 'true', ВидОперации: 'ОплатаПокупателя', Контрагент: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Организация: LLP, СуммаДокумента: '1160', ВалютаДокумента: KZT, НазначениеПлатежа: 'Оплата по счёту 1',
        РасшифровкаПлатежа: [{ ДоговорКонтрагента: SALE_CONTRACT, СчетНаОплату: INVOICE, СуммаПлатежа: '1160' }] },
      { Ref: g(617), DeletionMark: 'false', Date: '2017-01-21T12:00:00', Number: 'РМШ00000002', Posted: 'false', Оплачено: 'true', ВидОперации: 'ОплатаПокупателя', Контрагент: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Организация: LLP, СуммаДокумента: '999', ВалютаДокумента: KZT },
    ]),
    'Документ.ПлатежноеПоручениеИсходящее': dataFile('DocumentObject.ПлатежноеПоручениеИсходящее', [
      { Ref: PAY_USD, DeletionMark: 'false', Date: '2017-03-01T12:00:00', Number: 'РМШ00000001', Posted: 'true', Оплачено: 'true', ВидОперации: 'ОплатаПоставщику', Контрагент: { type: 'cc:CatalogRef.Контрагенты', value: FOREIGN }, Организация: LLP, СуммаДокумента: '100', ВалютаДокумента: USD, НазначениеПлатежа: 'Оплата 100 USD' },
    ]),
    'Документ.РасходныйКассовыйОрдер': dataFile('DocumentObject.РасходныйКассовыйОрдер', [
      { Ref: CASH_OUT, DeletionMark: 'false', Date: '2017-02-10T12:00:00', Number: 'РМШ00000001', Posted: 'true', Оплачено: '', ВидОперации: 'ВыдачаДенежныхСредствПодотчетнику', Контрагент: { type: 'cc:CatalogRef.ФизическиеЛица', value: PERSON }, Организация: LLP, СуммаДокумента: '2000', ВалютаДокумента: KZT, Основание: 'На хозяйственные нужды', Выдать: 'Абаеву Б. О.' },
    ]),
    'Документ.ОплатаОтПокупателяПлатежнойКартой': dataFile('DocumentObject.ОплатаОтПокупателяПлатежнойКартой', [
      { Ref: CARD, DeletionMark: 'false', Date: '2017-02-15T12:00:00', Number: 'РМШ00000001', Posted: 'true', ВидОперации: 'ОплатаПокупателя', Контрагент: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Организация: LLP, СуммаДокумента: '700', ВалютаДокумента: KZT },
    ]),
    'Документ.НачислениеЗарплатыРаботникамОрганизаций': dataFile('DocumentObject.НачислениеЗарплатыРаботникамОрганизаций', [
      { Ref: g(621), DeletionMark: 'false', Date: '2026-01-31T12:00:00', Number: 'РМШ00000001', Posted: 'true', Организация: LLP, ПериодРегистрации: '2026-01-01T00:00:00', Начисления: [{ Сотрудник: EMP, Физлицо: PERSON, Результат: '285000' }] },
      { Ref: g(622), DeletionMark: 'false', Date: '2026-01-31T12:00:00', Number: 'РМШ00000002', Posted: 'true', Организация: BRANCH, ПериодРегистрации: '2026-01-01T00:00:00', Начисления: [{ Сотрудник: EMP2, Физлицо: PERSON, Результат: '15000' }] },
      { Ref: g(623), DeletionMark: 'false', Date: '2017-05-31T12:00:00', Number: 'РМШ00000003', Posted: 'true', Организация: LLP, ПериодРегистрации: '2017-05-01T00:00:00', Начисления: [{ Сотрудник: EMP3, Физлицо: PERSON2, Результат: '70000' }] },
      { Ref: g(624), DeletionMark: 'false', Date: '2026-02-28T12:00:00', Number: 'РМШ00000004', Posted: 'false', Организация: LLP, ПериодРегистрации: '2026-02-01T00:00:00', Начисления: [{ Сотрудник: EMP, Физлицо: PERSON, Результат: '85000' }] },
      { Ref: g(626), DeletionMark: 'false', Date: '2026-03-31T12:00:00', Number: 'РМШ00000005', Posted: 'true', Организация: LLP, ПериодРегистрации: '2026-03-01T00:00:00', Начисления: [{ Сотрудник: EMP, Физлицо: PERSON, Результат: '90000' }] },
    ]),
    'Справочник.ВычетыИПН': dataFile('CatalogObject.ВычетыИПН', [
      { Ref: g(831), DeletionMark: 'false', Code: '000000014', Description: 'Базовый вычет', PredefinedDataName: 'БазовыйНалоговыйВычет' },
      { Ref: g(832), DeletionMark: 'false', Code: '000000008', Description: 'Расходы на оплату медицинских услуг', PredefinedDataName: 'НаОплатуМедицинскихУслуг' },
    ]),
    // The basic deduction from January; from March the employee withdraws it (НаличиеЗаявления = false).
    'Документ.ЗаявлениеНаПредоставлениеВычетовИПН': dataFile('DocumentObject.ЗаявлениеНаПредоставлениеВычетовИПН', [
      { Ref: g(841), DeletionMark: 'false', Date: '2026-01-05T09:00:00', Number: 'РМШ00000001', Posted: 'true', Организация: LLP, Сотрудник: PERSON, Месяц: '2026-01-01T00:00:00', МесяцЗавершения: '0001-01-01T00:00:00', НаличиеЗаявления: 'true',
        Вычеты: [{ ВидВычетаИПН: g(831), ПредоставлятьВычет: 'true', Основание: '' }, { ВидВычетаИПН: g(832), ПредоставлятьВычет: 'true', Основание: '' }] },
      { Ref: g(842), DeletionMark: 'false', Date: '2026-03-02T09:00:00', Number: 'РМШ00000002', Posted: 'true', Организация: LLP, Сотрудник: PERSON, Месяц: '2026-03-01T00:00:00', МесяцЗавершения: '0001-01-01T00:00:00', НаличиеЗаявления: 'false', Вычеты: [] },
      { Ref: g(843), DeletionMark: 'false', Date: '2026-04-02T09:00:00', Number: 'РМШ00000003', Posted: 'false', Организация: LLP, Сотрудник: PERSON, Месяц: '2026-04-01T00:00:00', МесяцЗавершения: '0001-01-01T00:00:00', НаличиеЗаявления: 'true',
        Вычеты: [{ ВидВычетаИПН: g(831), ПредоставлятьВычет: 'true', Основание: '' }] },
    ]),
    'Документ.РасчетУдержанийРаботниковОрганизаций': dataFile('DocumentObject.РасчетУдержанийРаботниковОрганизаций', [
      { Ref: g(625), DeletionMark: 'false', Date: '2026-01-31T12:00:00', Number: 'РМШ00000001', Posted: 'true', Организация: LLP, ПериодРегистрации: '2026-01-01T00:00:00',
        ИсчисленныйИПН: [{ ФизЛицо: PERSON, Налог: '5500', ПримененныйВычет: '129750', МесяцНалоговогоПериода: '2026-01-01T00:00:00' }],
        ИсчисленныйОПВ: [{ ФизЛицо: { type: 'cc:CatalogRef.ФизическиеЛица', value: PERSON }, Взнос: '10000' }],
        ИсчисленныеВОСМС: [{ ФизЛицо: { type: 'cc:CatalogRef.ФизическиеЛица', value: PERSON }, Взнос: '2000' }, { ФизЛицо: { type: 'cc:CatalogRef.Контрагенты', value: BUYER }, Взнос: '0' }] },
    ]),
    'Документ.Доверенность': dataFile('DocumentObject.Доверенность', [
      { Ref: ATTORNEY, DeletionMark: 'false', Date: '2017-03-04T12:00:00', Number: 'РМШ00000001', Posted: 'false', ДатаДействия: '2017-03-14T00:00:00', Контрагент: SUPPLIER, НаПолучениеОт: 'ИП Сидоров', Организация: LLP, ФизЛицо: PERSON,
        Товары: [{ НаименованиеТовара: FLOUR, Количество: '10' }] },
    ]),
    'Документ.СчетНаОплатуПокупателю': dataFile('DocumentObject.СчетНаОплатуПокупателю', [
      { Ref: INVOICE, DeletionMark: 'false', Date: '2017-01-10T12:00:00', Number: 'РМШ00000001', Posted: 'false', ВалютаДокумента: KZT, Контрагент: BUYER, Организация: LLP, СуммаВключаетНДС: 'true', СуммаДокумента: '1160',
        Товары: [{ Номенклатура: GOODS, Количество: '10', Сумма: '1160', СтавкаНДС: VAT16, СуммаНДС: '160' }] },
    ]),
    'РегистрБухгалтерии.Типовой': registerFile([
      // Money: opening balances, a bank receipt, cash given to an accountable person, a dollar payment
      // (1040, in tenge at the 1C rate) and the exchange difference of month closing.
      record('2016-12-31', { account: ACC[1030] }, { account: ACC[6010] }, '100000', { recorder: ['ВводНачальныхОстатков', OPENING] }),
      record('2016-12-31', { account: ACC[1010] }, { account: ACC[6010] }, '5000', { recorder: ['ВводНачальныхОстатков', OPENING] }),
      record('2017-02-10', { account: ACC[6010] }, { account: ACC[1010] }, '2000', { recorder: ['РасходныйКассовыйОрдер', CASH_OUT] }),
      record('2017-03-01', { account: ACC[3310] }, { account: ACC[1040] }, '47000', { recorder: ['ПлатежноеПоручениеИсходящее', PAY_USD] }),
      record('2017-03-31', { account: ACC[1040] }, { account: ACC[6010] }, '500', { recorder: ['ЗакрытиеМесяца', CLOSING] }),
      // Opening stock, purchase and sale of goods; 1360 (reserve) must not count as stock.
      record('2016-12-31', { account: ACC[1330], dims: [['CatalogRef.Номенклатура', GOODS]] }, { account: ACC[6010] }, '3800', { qtyDr: '100' }),
      record('2017-01-14', { account: ACC[6010] }, { account: ACC[1330], dims: [['CatalogRef.Номенклатура', GOODS]] }, '380', { qtyCr: '10' }),
      record('2017-02-01', { account: ACC[1330], dims: [['CatalogRef.Номенклатура', FLOUR]] }, { account: ACC[3310], dims: [['CatalogRef.Контрагенты', SUPPLIER], ['CatalogRef.ДоговорыКонтрагентов', PURCHASE_CONTRACT], ['DocumentRef.ПоступлениеТоваровУслуг', PURCHASE]] }, '5000', { qtyDr: '50' }),
      record('2017-02-20', { account: ACC[6010] }, { account: ACC[1330], dims: [['CatalogRef.Номенклатура', GOODS]] }, '190', { qtyCr: '5', org: BRANCH }),
      record('2017-02-28', { account: ACC[6010] }, { account: ACC[1360], dims: [['CatalogRef.Номенклатура', GOODS]] }, '50'),
      // Settlements: the first sale is paid, the second is not; the purchase is unpaid.
      record('2017-01-14', { account: ACC[1210], dims: [['CatalogRef.Контрагенты', BUYER], ['CatalogRef.ДоговорыКонтрагентов', SALE_CONTRACT], ['DocumentRef.РеализацияТоваровУслуг', SALE1]] }, { account: ACC[6010] }, '1160'),
      record('2017-01-20', { account: ACC[1030] }, { account: ACC[1210], dims: [['CatalogRef.Контрагенты', BUYER], ['CatalogRef.ДоговорыКонтрагентов', SALE_CONTRACT], ['DocumentRef.РеализацияТоваровУслуг', SALE1]] }, '1160', { recorder: ['ПлатежноеПоручениеВходящее', PAY_IN] }),
      record('2017-02-20', { account: ACC[1210], dims: [['CatalogRef.Контрагенты', BUYER], ['CatalogRef.ДоговорыКонтрагентов', SALE_CONTRACT], ['DocumentRef.РеализацияТоваровУслуг', SALE2]] }, { account: ACC[6010] }, '1120', { org: BRANCH }),
      // An advance from the buyer, and part of the purchase debt offset after March 1.
      record('2017-02-25', { account: ACC[6010] }, { account: ACC[3510], dims: [['CatalogRef.Контрагенты', BUYER], ['CatalogRef.ДоговорыКонтрагентов', SALE_CONTRACT]] }, '700'),
      record('2017-03-20', { account: ACC[6010] }, { account: ACC[3310], dims: [['CatalogRef.Контрагенты', SUPPLIER], ['DocumentRef.ПоступлениеТоваровУслуг', FX_PURCHASE]] }, '47000', { recorder: ['ПоступлениеТоваровУслуг', FX_PURCHASE] }),
      record('2017-03-15', { account: ACC[3310], dims: [['CatalogRef.Контрагенты', SUPPLIER], ['CatalogRef.ДоговорыКонтрагентов', PURCHASE_CONTRACT], ['DocumentRef.ПоступлениеТоваровУслуг', PURCHASE]] }, { account: ACC[6010] }, '2000'),
      record('2018-03-31', { account: ACC[1330], dims: [['CatalogRef.Номенклатура', GOODS]] }, { account: ACC[6010] }, '380', { qtyDr: '10' }),
    ]),
  };
  const entries = [], contents = [];
  Object.entries(files).forEach(([type, xml], i) => {
    const name = `${g(1000 + i).replace(/^0+/, 'a')}.xml`;
    entries.push([`Data/${name}`, xml]);
    contents.push(`<File xmlns="http://www.1c.ru/1cFresh/Data/Dump/1.0.2.1"><Name>${name}</Name><Directory>Data</Directory><Type>InfobaseData</Type><Size>${Buffer.byteLength(xml)}</Size><DataType>${type}</DataType><Count>${(xml.match(/<DumpElement>/g) ?? []).length}</Count></File>`);
  });
  // Documents Suzu does not read are only counted from PackageContents.xml; their files are never opened.
  Object.entries({ 'Документ.ПринятиеКУчетуОС': 3, 'Документ.ВозвратЗарплатыРаботниковОрганизаций': 1, 'Документ.ЗакрытиеМесяца': 2, 'Документ.СчетФактураВыданный': 4 }).forEach(([type, count], i) => {
    contents.push(`<File xmlns="http://www.1c.ru/1cFresh/Data/Dump/1.0.2.1"><Name>${g(2000 + i).replace(/^0+/, 'b')}.xml</Name><Directory>Data</Directory><Type>InfobaseData</Type><Size>100</Size><DataType>${type}</DataType><Count>${count}</Count></File>`);
  });
  return zip([
    ['DumpInfo.xml', `﻿<XDTODataObject xmlns="http://www.1c.ru/1cFresh/Data/Dump/1.0.2.1"><DumpInfo><Created>2026-12-04T18:28:46</Created><Configuration><Name>${configuration}</Name><Version>3.0.75.1</Version></Configuration></DumpInfo></XDTODataObject>`],
    ['PackageContents.xml', `﻿<?xml version="1.0" encoding="UTF-8"?><Data>${contents.join('')}</Data>`],
    ['Users.xml', 'not read'],
    ...entries,
  ]);
}

module.exports = {
  archive, LLP, BRANCH, IP, BUYER, SUPPLIER, FOREIGN, GOODS, FLOUR, SERVICE, SALE_CONTRACT, PURCHASE_CONTRACT, WITHOUT, OTHER, SALE1, SALE2, PURCHASE,
  EMP, EMP2, EMP3, PERSON, PAY_IN, CASH_OUT, CARD, PAY_USD, CLOSING, ATTORNEY, INVOICE, ADVANCE, EXTRA_COSTS, ACT, FX_PURCHASE, SALE_RETURN, PURCHASE_RETURN, RAW_RETURN, CUSTOMS, EAEU,
};
