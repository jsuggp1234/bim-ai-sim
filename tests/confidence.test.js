// 숫자의 근거: 검증용 현장(보정에 쓰지 않은 실제 현장)으로 모델 공기와 범위(P10~P90)를 확인한다
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => delete mem[k] };
const { store } = await import('../src/store.js');
const { pipeline } = await import('../src/pipeline.js');
const { HOLDOUT, REAL_SITES, planSpan } = await import('../src/sim/bench.js');
const { holdoutStats, modelSigma, timeGrade, costGrade, SIGMA_ALL, basisText } = await import('../src/sim/confidence.js');

function run(h) {
  store.set({ use: h.g, site: { id: 'custom', name: h.name, lat: 37.5, lng: 127, area: h.area, aspect: 1.3 }, mass: null, massx: { [h.g]: h.in }, methods: {}, opt: {}, proc: null, cost: null, useMap: false });
  const R = pipeline();
  return { R, months: planSpan((h.which === 'base' ? R.base() : R).S, R.gen).months };
}
const res = HOLDOUT.map(h => ({ h, ...run(h) }));

test('검증용 현장: 보정용 82곳과 겹치지 않고, 적어 둔 모델 공기가 지금 모델과 같다', () => {
  assert.equal(HOLDOUT.length, 9);
  HOLDOUT.forEach(h => assert.ok(!REAL_SITES.some(r => r.name === h.name), `${h.name}이 보정용 현장에도 있음`));
  // 모델을 바꾸면 bench.js HOLDOUT의 sim 값을 다시 적어야 한다 (검증 오차가 화면에 그대로 나가므로)
  res.forEach(({ h, months }) => assert.ok(Math.abs(months - h.sim) < 0.15, `${h.name}: 모델 ${months.toFixed(1)} vs 적어 둔 값 ${h.sim}`));
});

test('검증 오차: 업무시설 평균 20% 이하, 물류센터 평균 12% 이하', () => {
  const o = holdoutStats('office'), l = holdoutStats('logistics');
  assert.ok(o.mae <= 0.2, `업무 ${(o.mae * 100).toFixed(1)}%`);
  assert.ok(l.mae <= 0.12, `물류 ${(l.mae * 100).toFixed(1)}%`);
  assert.equal(timeGrade('logistics'), 'A'); assert.equal(timeGrade('office'), 'B'); assert.equal(timeGrade('housing'), 'B');
  assert.equal(timeGrade(null), 'D'); assert.equal(costGrade('housing'), 'B'); assert.equal(costGrade('office'), 'D');
});

test('범위(P10~P90)가 검증용 실제 공기를 덮는다: 몬테카를로만으로는 좁고, 모델 오차를 넣으면 9곳 중 6곳 이상 (지금 6곳, 명목 80%)', () => {
  let inCal = 0, inMc = 0;
  res.forEach(({ h, R }) => {
    // 견줄 공정이 추천 공법이면 그대로, 기준선이면 기준선과 추천의 비율로 옮겨 본다
    const c = R.conf(), k = h.sim / planSpan(R.S, R.gen).months;
    const real = h.months / k;
    if (real >= c.time.p10 && real <= c.time.p90) inCal++;
    if (real >= c.time.mcP10 && real <= c.time.mcP90) inMc++;
    assert.ok(c.time.p90 - c.time.p10 > c.time.mcP90 - c.time.mcP10, `${h.name}: 모델 오차를 넣은 범위가 더 넓어야 함`);
  });
  assert.ok(inCal >= 6, `모델 오차 포함 범위 안 ${inCal}/9`);
  assert.ok(inMc < inCal, `몬테카를로만 ${inMc}/9`);
});

test('모델 오차 크기: 검증 현장이 있으면 그 오차, 없으면 실제 현장 흩어짐, 자료가 없으면 더 넓게', () => {
  assert.equal(modelSigma('office').from, 'holdout');
  assert.equal(modelSigma('housing').from, 'spread');
  assert.ok(SIGMA_ALL > 0.12 && SIGMA_ALL < 0.25, `전체 흩어짐 ${SIGMA_ALL.toFixed(3)}`);
  assert.ok(modelSigma(null).sigma > modelSigma('housing').sigma);
  const c = res[0].R.conf();
  assert.ok(c.time.p10 < c.time.point && c.time.point < c.time.p90);
  assert.ok(c.cost.p10 < c.cost.point && c.cost.point < c.cost.p90);
  assert.match(basisText(c), /검증 현장 5곳/);
});
