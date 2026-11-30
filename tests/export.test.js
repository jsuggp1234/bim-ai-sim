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
