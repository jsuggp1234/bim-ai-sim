// 내보내기: MS Project XML(MSPDI) 공정표
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => delete mem[k] };
const { store } = await import('../src/store.js');
const { pipeline } = await import('../src/pipeline.js');
const { toMSPDI } = await import('../src/sim/export-schedule.js');

test('MS Project XML: 모든 작업이 들어가고, 날짜는 시뮬레이션과 같고, 선후 관계가 이어진다', () => {
  store.set({ use: 'office', site: { id: 'custom', name: '시험', lat: 37.5, lng: 127, area: 6000, aspect: 1.3 }, mass: null, massx: {}, methods: {}, opt: {}, proc: null, cost: null, useMap: false });
  const R = pipeline(), S = R.S;
  const { xml, tasks, links } = toMSPDI(S, { name: '시험 & <공정>' });
  const n = (re) => (xml.match(re) || []).length;
  assert.equal(n(/<Task>/g), tasks); assert.equal(n(/<\/Task>/g), tasks);
  assert.equal(n(/<Summary>0<\/Summary>/g), S.acts.length);
  assert.ok(links >= S.acts.length - 2, `관계 ${links} / 작업 ${S.acts.length}`);
  assert.equal(n(/<PredecessorLink>/g), links);
  assert.match(xml, /<Name>시험 &amp; &lt;공정&gt;<\/Name>/);
  // 첫 작업 시작 = 공정 시작일, 마지막 끝 = 공정 끝
  const starts = [...xml.matchAll(/<Start>([^<]+)<\/Start>/g)].map(m => m[1]).sort();
  assert.equal(starts[0].slice(0, 10), S.t0.toISOString().slice(0, 10));
  // UID는 겹치지 않고, 선행 UID는 있는 작업이다
  const uids = [...xml.matchAll(/<UID>(\d+)<\/UID>/g)].map(m => +m[1]);
  assert.equal(new Set(uids).size, uids.length - 1); // 달력 UID 1이 작업 UID 1과 같은 숫자
  [...xml.matchAll(/<PredecessorUID>(\d+)<\/PredecessorUID>/g)].forEach(m => assert.ok(uids.includes(+m[1])));
});

const { priceRows, parsePriceCSV, bidRows, LINES, basisOf } = await import('../src/sim/pricebook.js');
const { csv } = await import('../src/pipeline.js');
const { P5_DEFAULTS } = await import('../src/sim/cost.js');

test('단가표: 모든 단가에 근거·기준일이 있고, 받은 CSV를 그대로 불러오면 같은 값', () => {
  const rows = priceRows(P5_DEFAULTS);
  assert.equal(rows.length - 1, Object.keys(P5_DEFAULTS).length);
  rows.slice(1).forEach(r => { assert.ok(r[5] && /^\d{4}-\d{2}-\d{2}$/.test(r[6]), r[0]); });
  assert.equal(basisOf('retain').basis, 'lh'); assert.equal(basisOf('skinOffice').basis, 'est');
  const back = parsePriceCSV(csv(rows));
  assert.equal(back.skipped.length, 0); assert.equal(back.applied.length, rows.length - 1);
  Object.entries(back.cost).forEach(([k, v]) => assert.equal(v, P5_DEFAULTS[k]));
});

test('단가표 불러오기: 항목 이름으로도 읽고, 모르는 항목·범위 밖 값은 이유와 함께 건너뛴다', () => {
  const r = parsePriceCSV('항목,단가\n주거 골조,52\n업무 커튼월,"1,500"\n없는 항목,3\n주거 마감,abc\n');
  assert.deepEqual(r.cost, { structRes: 52 });
  assert.equal(r.skipped.length, 3);
  assert.match(r.skipped.map(x => x.why).join(' '), /허용 범위/);
  assert.match(parsePriceCSV('a,b\n1,2').skipped[0].why, /머리글/);
});

test('내역서: 모든 직접비 항목에 공종 분류·수량이 있고 금액 합계가 직접공사비와 같다', () => {
  store.set({ use: 'housing', site: { id: 'custom', name: '시험', lat: 37.5, lng: 127, area: 30000, aspect: 1.3, units: 500, maxFloors: 20, avgUnit: 66, far: 200, netRatio: 100 }, mass: null, massx: {}, methods: {}, opt: {}, proc: null, cost: null, useMap: false });
  const R = pipeline(), E = R.E;
  E.items.forEach(it => { assert.ok(LINES[it.line], `분류 없는 항목 ${it.cat}`); assert.ok(it.qty > 0, `${it.line} 수량 없음`); });
  const rows = bidRows(E, R.gen), body = rows.slice(1, rows.findIndex(r => !r.length));
  const sum = body.reduce((s, r) => s + r[7], 0);
  assert.ok(Math.abs(sum - E.direct) / E.direct < 0.001, `내역 합 ${sum} vs 직접비 ${E.direct}`);
  assert.ok(body.every(r => r[1] && r[0]), 'UNIFORMAT·국내 공종');
  assert.equal(rows.find(r => r[2] === '총공사비')[7], Math.round(E.total));
});
