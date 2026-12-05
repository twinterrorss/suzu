// ISNA JSON export: the structure must match files exported from 1C for ISNA (anonymized
// skeletons in tests/fixtures/isna), values come from the computed declarations.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('./load.cjs');
const I = require('../src/utils/declarations/isna.ts');
const F910 = require('../src/utils/declarations/form910.ts');
const D200 = require('../src/utils/declarations/form200.ts');
const D300 = require('../src/utils/declarations/form300.ts');
const V = require('../src/utils/vat.ts');

const sample = form => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/isna', form + '.json'), 'utf8'));
/** Keys of nested objects; leaves and array contents are not compared. */
const shape = x => Array.isArray(x) ? '[]' : x !== null && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map(k => [k, shape(x[k])])) : '*';
const shapeDiff = (a, b, at = '') => {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b ? [] : [at];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap(k => !(k in a) ? [`${at}.${k} лишний в образце`] : !(k in b) ? [`${at}.${k} лишний у нас`] : shapeDiff(a[k], b[k], `${at}.${k}`));
};
const assertShape = (ours, form) => assert.deepEqual(shapeDiff(shape(sample(form)), shape(ours)), []);

const IP = {bin_iin:'900101300017',organization_name:'Индивидуальный предприниматель Иванов',entity_type:'ip',director_name:'Иванов Иван Иванович'};
const common = {noticeNumber:'',noticeDate:'',director:'Иванов Иван Иванович',ogdLocation:'6205',submitDate:'2026-11-09',currency:'KZT',resident:true};
const decl = (form, period, data, kind='regular') => ({id:'x',form,year:2026,period,kind,status:'draft',updatedAt:'',data:{...common,...data}});
const payroll = (month, gross=150000) => ({id:month,period:month+' 2026',status:'Выплачено',employees:1,totalSalary:gross,taxes:0,netPayout:0,
  employeeEntries:[{id:'e1',name:'Сотрудник',position:'',grossSalary:gross,taxes:0,netSalary:0}]});

test('ISNA 200.00: structure as exported from 1C, entrepreneur on the general regime as in the sample',()=>{
  const company = {...IP,tax_regime:'general'};
  const declaration = decl('200.00',3,{...D200.emptyData200(company,2026),...common,ipIncome:[100000,100000,100000]});
  const result = D200.build200({declaration,company,payrolls:['Июль','Август','Сентябрь'].map(m=>payroll(m))});
  assert.deepEqual(result.errors,[]);
  const json = I.isna200(declaration,company,result);
  assertShape(json,'200');
  assert.equal(json.periodType,'QUARTER'); assert.equal(json.periodValue,3); assert.equal(json.fnoYear,2026);
  assert.equal(json.taxpayerType,'IP'); assert.equal(json.taxpayerCode,'900101300017'); assert.deepEqual(json.declarationTypes,['NEXT_PRIORITY']);
  const c = json.fnoContent;
  assert.equal(c.type,'fno200');
  assert.equal(c.taxpayerResponsibility.declarationDate,'09.11.2026');
  assert.equal(c.taxpayerResponsibility.fullNameOfHead,'Иванов Иван Иванович');
  assert.deepEqual(c.commonInfo._10,{_1:1,_2:1,_3:1,_4:null,_5:null,_6:null});
  assert.equal(c.commonInfo._9,'A');
  // Same figures as the 1C sample (social tax, ОПВ, СО, ОСМС; ИПН differs: 30 MRP deduction in 2026).
  const ind = c.calculatedIndicators;
  assert.deepEqual(ind._002,{I:15000,II:15000,III:15000,total:45000});
  assert.deepEqual(ind._003,{I:null,II:null,III:null,total:null});
  assert.equal(ind._004.total,30000); assert.equal(ind._007.total,38925); assert.equal(ind._008.total,20250);
  assert.equal(ind._009.total,15000); assert.equal(ind._010.total,13500); assert.equal(ind._011.total,9000);
  assert.equal(ind._012.total,17850); assert.equal(ind._013.total,15750); assert.equal(ind._014.total,10500);
  const app = c.application_01;
  assert.equal(app._001.total,450000); assert.equal(app._001.A,450000);
  assert.deepEqual(app._016,{I:2,II:2,III:2,total:6});
  assert.equal(app._012.total,300000); assert.equal(app._017.total,405000); assert.equal(app._018.total,300000);
  assert.equal(app._019.total,450000); assert.equal(app._020.total,450000); assert.equal(app._021.total,357000);
  assert.equal(app._002,null); assert.deepEqual(app._013,{I:null,II:null,III:null});
});

test('ISNA 300.00: structure as exported from 1C, VAT certificate, method and amounts',()=>{
  const company = {bin_iin:'971240001315',organization_name:'ТОО «Тест»',entity_type:'too',tax_regime:'general',vat_payer:true,director_name:'Петров П. П.'};
  const sales = [V.withVat({date:'2026-10-05',amount:1160},'16'),V.withVat({date:'2026-12-01',amount:300},'none')];
  const expenses = [V.withVat({date:'2026-10-10',amount:580},'16')];
  const declaration = decl('300.00',4,{...D300.emptyData300(company,{vatCertSeries:'60001',vatCertNumber:'0012345'}),...common});
  const result = D300.build300({declaration,company,sales,expenses});
  assert.deepEqual(result.errors,[]);
  const json = I.isna300(declaration,company,result);
  assertShape(json,'300');
  const c = json.fnoContent;
  assert.equal(json.taxpayerType,'UL');
  assert.deepEqual([c.commonInfo._9,c.commonInfo._10A,c.commonInfo._10B],['01','60001','0012345']);
  assert.deepEqual(c.commonInfo._12,{A:false,B:true});
  const v = c.VATCalculation, a = c.amountOfVAT;
  assert.deepEqual(v._001,{A:{value:1000},B:{value:160}});
  assert.deepEqual(v._001_I_1,{A:1000,B:160});
  assert.deepEqual(v._005,{value:300,manual:true});
  assert.equal(v._006,1300); assert.equal(v._006_I,1000);
  assert.deepEqual(v._007,{value:76.92,manual:true});
  assert.equal(v._012,160);
  assert.deepEqual(a._013,{A:{value:500},B:{value:80}});
  assert.equal(a._023,80); assert.deepEqual(a._025,{I:62,II:null,III:null,IV:null}); assert.equal(a._026.I,18);
  assert.deepEqual(c.VATCalculations._030,{I:{value:98,manual:true},II:{value:null,manual:true}});
  const separate = decl('300.00',4,{...declaration.data,method:'separate'});
  const sep = I.isna300(separate,company,D300.build300({declaration:separate,company,sales,expenses}));
  assert.equal(sep.fnoContent.commonInfo._9,'02'); assert.equal(sep.fnoContent.amountOfVAT._025.II,80);
  // The certificate is required and carried over to a new declaration.
  const noCert = decl('300.00',4,{...D300.emptyData300(company),...common});
  assert.match(D300.build300({declaration:noCert,company,sales,expenses}).errors.join(' '),/свидетельства/);
});

test('ISNA 910.00: structure as exported from 1C, appendix rows, social payments by month',()=>{
  const company = IP;
  const data = {...F910.emptyData910({oked:'46909',director_name:'Иванов Иван Иванович',entity_type:'ip'},2026),
    places:[{ugd:'6205',city:'Алматы',street:'Абая',house:'1',flat:'',rate:4,income:null}],ogdLocation:'6205',submitDate:'2026-11-27',
    ipIncome:[100000,85000,85000,85000,85000,85000]};
  const declaration = {id:'x',form:'910.00',year:2026,period:1,kind:'regular',status:'draft',updatedAt:'',data};
  const result = F910.build910({declaration,company,ledgerIncome:10_000_000,suggestedReduction:0});
  assert.deepEqual(result.errors,[]);
  const json = I.isna910(declaration,company,result);
  assertShape(json,'910');
  const c = json.fnoContent;
  assert.equal(json.periodType,'HALF_YEAR'); assert.deepEqual(json.taxpayerCategories,['B']);
  assert.deepEqual([c.commonInfo._4,c.commonInfo._8,c.commonInfo._10.A,c.commonInfo._10.B],['IP','A','46909','']);
  assert.deepEqual(c.commonInfo.selectedApplications,['application_01']);
  assert.deepEqual(c.calculatedTax,{_001:10_000_000,_002:null,_003:10_000_000,_004:400_000});
  // Own social contributions from the declared income without deducting ОПВ: 5% of 100 000.
  assert.equal(c.calculatedSocialPaymentForIP._006.I,5000); assert.equal(c.calculatedSocialPaymentForIP._005.I,100000);
  assert.equal(c.calculatedSocialPaymentForIP._008.total,10000+8500*5);
  assert.equal(c.application_01._3,1);
  // As in 1C: row "000001" is ИТОГО, places start from "000002", K is {value, manual}.
  const rows = c.application_01.table;
  assert.deepEqual(rows[0],{A:'000001',B:null,C:null,D:null,E:null,F:null,G:null,H:10_000_000,I:100,J:null,K:{value:10_000_000,manual:true},L:400_000,index:0});
  assert.deepEqual(rows[1],{A:'000002',B:'6205',C:'Алматы',D:'Абая',E:'1',F:'',G:4,H:10_000_000,I:100,J:null,K:{value:10_000_000,manual:true},L:400_000,index:1});
  const appendixSample = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/isna/910-01.json'),'utf8'));
  assert.deepEqual(rows.map(shape),appendixSample.table.map(shape));
  assert.deepEqual(Object.keys(c.application_01).sort(),Object.keys(appendixSample).sort());
  assert.equal(json.ogdCodeByLocation,'6205'); assert.equal(json.ogdCodeByResidence,null);
});

test('ISNA: kind of declaration, notice number and date, offices as in the 1C samples',()=>{
  const company = IP;
  const base = {...F910.emptyData910({oked:'46909',director_name:'Иванов Иван Иванович',entity_type:'ip'},2026),
    places:[{ugd:'6205',city:'Алматы',street:'Абая',house:'1',flat:'',rate:4,income:null}],ogdLocation:'6205',ogdResidence:'6206',submitDate:'2026-11-27'};
  const make = (kind, extra={}) => {
    const declaration = {id:'x',form:'910.00',year:2026,period:1,kind,status:'draft',updatedAt:'',data:{...base,...extra}};
    const result = F910.build910({declaration,company,ledgerIncome:1_000_000,suggestedReduction:0});
    assert.deepEqual(result.errors,[]);
    return I.isna910(declaration,company,result);
  };
  const codes = {initial:'PRIORITY',regular:'NEXT_PRIORITY',additional:'ADDITIONAL',liquidation:'LIQUIDATION'};
  for (const [kind,code] of Object.entries(codes)) {
    const json = make(kind);
    assert.deepEqual(json.declarationTypes,[code]); assert.equal(json.noticeNumber,''); assert.equal(json.noticeDate,null);
    assert.deepEqual(I.isnaBlockers({form:'910.00',kind,errors:[],inputErrors:0}),[]);
  }
  const notice = make('notice',{noticeNumber:' 777123 ',noticeDate:'2026-11-14'});
  assert.deepEqual(notice.declarationTypes,['BY_NOTIFICATION']);
  assert.equal(notice.noticeNumber,'777123'); assert.equal(notice.noticeDate,'14.11.2026');
  assert.equal(notice.ogdCodeByLocation,'6205'); assert.equal(notice.ogdCodeByResidence,'6206');
  // 200.00 and 300.00 take the offices from the common fields too.
  const company200 = {...IP,tax_regime:'general'};
  const declaration = decl('200.00',3,{...D200.emptyData200(company200,2026),...common,ogdResidence:'6206'},'additional');
  const result = D200.build200({declaration,company:company200,payrolls:[]});
  const json = I.isna200(declaration,company200,result);
  assert.deepEqual([json.declarationTypes[0],json.ogdCodeByLocation,json.ogdCodeByResidence],['ADDITIONAL','6205','6206']);
  assert.match(I.isnaNotes('200.00','additional').join(' '),/910\.00/);
  assert.match(D200.build200({declaration:{...declaration,data:{...declaration.data,ogdResidence:'62'}},company:company200,payrolls:[]}).errors.join(' '),/месту жительства/);
});

test('ISNA export is offered for 910/300/200 declarations of any kind without errors',()=>{
  assert.deepEqual(I.isnaBlockers({form:'200.00',kind:'regular',errors:[],inputErrors:0}),[]);
  assert.match(I.isnaBlockers({form:'100.00',kind:'regular',errors:[],inputErrors:0}).join(' '),/100\.00/);
  assert.deepEqual(I.isnaBlockers({form:'910.00',kind:'additional',errors:[],inputErrors:0}),[]);
  assert.match(I.isnaBlockers({form:'300.00',kind:'regular',errors:['x'],inputErrors:0}).join(' '),/ошибки/);
  assert.equal(I.isnaNotes('200.00','regular').length,0);
  assert.equal(I.isnaNotes('910.00','notice').length,0);
  assert.equal(I.isnaFileName('910.00',2026,1,'900101300017'),'910.00_2026_1_900101300017.json');
});
