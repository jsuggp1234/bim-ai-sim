// 설계 모델(IFC) 불러오기: web-ifc로 실제 IFC 파일을 읽어 층·층고·바닥 면적·지하 층을 뽑고, 그 모델로 공정·예산·범위가 계산되는지 본다
// fixtures/sample-8f.ifc: IfcOpenShell로 만든 시험 모델 (IFC4, mm 단위, 지하 2층 40×30m · 지상 8층 30×18m, 1층 4.5m · 기준층 3.2m, 분류 안 된 요소 2개)
// fixtures/example-2f.ifc: web-ifc 저장소 예제 (IFC2X3, Revit 내보내기, 2개 층 철골)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as W from 'web-ifc';
import { readIFC } from '../src/sim/ifcread.js';
import { modelFromIFC, parseBoundary, hull, polyArea, mbr, defaultSiteFor } from '../src/sim/ifcmodel.js';

const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => delete mem[k] };
const { store } = await import('../src/store.js');
const { pipeline } = await import('../src/pipeline.js');

const api = new W.IfcAPI(); await api.Init();
const load = (f) => modelFromIFC(readIFC(api, W, new Uint8Array(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)))), f);
const M8 = load('sample-8f.ifc'), M2 = load('example-2f.ifc');

test('IFC 읽기: 지상 8층·지하 2층, 층고와 바닥 면적이 모델과 같다 (mm 단위 환산)', () => {
  assert.equal(M8.schema, 'IFC4');
  assert.equal(M8.floors.length, 8);
  assert.equal(M8.basement.length, 2);
  assert.deepEqual(M8.floors.map(f => f.h), [4.5, 3.2, 3.2, 3.2, 3.2, 3.2, 3.2, 3.2]);
  M8.floors.forEach(f => { assert.ok(Math.abs(f.area - 540) < 6, `${f.name} ${f.area}`); assert.equal(f.src, 'slab'); });
  M8.basement.forEach(f => { assert.ok(Math.abs(f.area - 1200) < 10, `${f.name} ${f.area}`); assert.equal(f.h, 4); });
  assert.deepEqual(M8.basement.map(f => f.name), ['B1', 'B2']);
  assert.ok(Math.abs(M8.typ.w - 30) < 0.5 && Math.abs(M8.typ.d - 18) < 0.5, `${M8.typ.w}×${M8.typ.d}`);
  assert.equal(M8.proxy, 2);
  assert.ok(M8.groups.wall >= 40 && M8.groups.slab === 10);
});

test('IFC 읽기: Revit에서 내보낸 IFC2X3 예제도 2개 층으로 읽는다', () => {
  assert.equal(M2.schema, 'IFC2X3');
  assert.equal(M2.floors.length, 2);
  assert.equal(M2.basement.length, 0);
  assert.ok(Math.abs(M2.floors[0].h - 3.14) < 0.01);
  assert.ok(M2.floors[0].area > 150 && M2.floors[0].area < 260, String(M2.floors[0].area));
  assert.ok(M2.total > 100);
});

test('평면 기하: 볼록 껍질·면적·최소 외접 사각형(돌아간 직사각형)', () => {
  const th = 30 * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
  const rect = [[0, 0], [40, 0], [40, 10], [0, 10], [20, 5]].map(([x, z]) => [x * c - z * s, x * s + z * c]);
  const H = hull(rect);
  assert.equal(H.length, 4);
  assert.ok(Math.abs(polyArea(H) - 400) < 1e-6);
  const R = mbr(H);
  assert.ok(Math.abs(R.w - 40) < 1e-6 && Math.abs(R.d - 10) < 1e-6);
  assert.ok(Math.abs(R.angle - 30) < 1e-6, String(R.angle));
});

test('대지 경계 붙여넣기: 좌표 → 면적·비례·방향, 잘못된 입력은 이유를 돌려준다', () => {
  const b = parseBoundary('0,0\n30,0\n30,20\n0,20\n0,0');
  assert.equal(b.area, 600); assert.equal(b.aspect, 1.5); assert.equal(b.n, 4); assert.equal(b.fill, 1);
  const L = parseBoundary('0 0; 20 0; 20 10; 10 10; 10 20; 0 20'); // ㄱ자 대지
  assert.equal(L.area, 300); assert.ok(L.fill < 0.8);
  assert.ok(parseBoundary('0,0\n1,1').error);
  assert.ok(parseBoundary('0,0\n3,0\n3,3').error, '너무 작은 면적(단위 실수)은 거절');
  assert.ok(parseBoundary('0,0\n30000,0\n30000,20000\n0,20000').error, 'mm 좌표는 거절');
});

test('설계 모델로 시뮬레이션: 건물 한 동이 모델의 층·면적 그대로 들어가고 공정·예산·범위가 계산된다', () => {
  store.set({ use: 'office', site: { id: 'custom', name: '시험 대지', lat: 37.5, lng: 127, area: 3000, aspect: 1.3 }, model: { ...M8, site: { area: 1400, aspect: 1.4, rot: 0, src: 'manual' } }, methods: {}, opt: {}, proc: null, cost: null, useMap: false });
  const R = pipeline();
  assert.equal(R.site.area, 1400);
  const above = R.gen.bldgs.filter(b => b.kind !== 'basement'), base = R.gen.bldgs.find(b => b.kind === 'basement');
  assert.equal(above.length, 1);
  assert.equal(above[0].storeys, 8);
  assert.ok(Math.abs(R.gen.totals.gfaAbove - M8.gfaAbove) < 1);
  assert.equal(base.floors.length, 2);
  assert.ok(Math.abs(base.gfa - M8.gfaBelow) < 1);
  assert.deepEqual(above[0].floors.map(f => f.h), M8.floors.map(f => f.h));
  // 공기: 소규모 건축 묶음(서울 근생·업무 20곳)의 실제 범위 안
  assert.ok(R.S.months >= 10 && R.S.months <= 30, `${R.S.months}개월`);
  const C = R.conf();
  assert.equal(C.group, 'small');
  assert.equal(C.time.grade, 'C');
  assert.equal(C.cost.grade, 'D');
  assert.ok(C.time.p10 < R.S.months && C.time.p90 > R.S.months);
  assert.ok(R.E.total > 0 && R.E.perM2 > 150 && R.E.perM2 < 900, `㎡당 ${R.E.perM2}`);
  // 공동주택 용도면 같은 모델이 주거 층으로 들어간다 (세대 수 추정)
  store.set({ use: 'housing' });
  const H = pipeline();
  assert.ok(H.gen.bldgs.some(b => b.kind === 'apt' && b.units > 20));
  // 모델을 지우면 원래 생성 규칙으로
  store.set({ model: null, use: 'office' });
  assert.ok(pipeline().gen.bldgs.filter(b => b.kind !== 'basement').length >= 1);
  assert.notEqual(pipeline().site.area, 1400);
});

test('대지를 넣지 않으면 건물 둘레 6m 여유로 기본 대지를 만든다', () => {
  const s = defaultSiteFor(M8);
  assert.equal(s.area, Math.round((M8.typ.w + 12) * (M8.typ.d + 12)));
  assert.ok(s.aspect >= 1);
});
